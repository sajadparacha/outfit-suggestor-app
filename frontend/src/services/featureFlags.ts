/**
 * Client-side feature flags (Virtual Dressing Room).
 *
 * Rules (see `docs/virtual-try-on/DECISIONS.md`):
 * - Fail closed: missing key, invalid body, non-2xx, network error → disabled.
 * - 5-minute TTL. Inside the TTL the last valid state may be used offline.
 * - After the TTL the flag reads as disabled even if it was previously enabled.
 * - Logout / account switch invalidates the cache; an in-flight stale response
 *   must never overwrite the new account's state.
 * - The singleton never persists the flag to localStorage: a browser restart
 *   re-fetches from the authenticated server.
 */
import { useEffect, useState } from 'react';
import { CapabilitiesResponse } from '../models/CapabilityModels';
import apiService from './ApiService';

export const FEATURE_FLAG_TTL_MS = 5 * 60 * 1000;

export type CapabilityFetcher = () => Promise<CapabilitiesResponse>;

type Snapshot = {
  readonly enabled: boolean;
  /** Epoch ms of the successful fetch, or `null` when nothing valid is cached. */
  readonly fetchedAt: number | null;
};

const DISABLED: Snapshot = { enabled: false, fetchedAt: null };

export class FeatureFlagClient {
  private snapshot: Snapshot = DISABLED;
  private inflight: Promise<boolean> | null = null;
  /** Bumped on invalidate; responses from an older generation are discarded. */
  private generation = 0;

  constructor(
    private readonly fetchCapabilities: CapabilityFetcher = () => apiService.getCapabilities(),
    private readonly now: () => number = () => Date.now(),
    private readonly ttlMs: number = FEATURE_FLAG_TTL_MS
  ) {}

  /** Synchronous read. Never triggers a network call. */
  isVirtualTryOnEnabled(): boolean {
    const { enabled, fetchedAt } = this.snapshot;
    if (fetchedAt === null) return false;
    if (this.now() - fetchedAt > this.ttlMs) return false;
    return enabled;
  }

  /** True when a successful fetch happened and its TTL has not elapsed. */
  hasFreshSnapshot(): boolean {
    if (this.snapshot.fetchedAt === null) return false;
    return this.now() - this.snapshot.fetchedAt <= this.ttlMs;
  }

  /** Drop cached state and ignore any in-flight response from the old account. */
  invalidate(): void {
    this.generation += 1;
    this.snapshot = DISABLED;
    this.inflight = null;
  }

  /**
   * Fetch capabilities. Concurrent callers share one request. A failure leaves any
   * still-fresh snapshot intact (so offline use within the TTL keeps working) but
   * never extends it.
   */
  refresh(): Promise<boolean> {
    if (this.inflight) return this.inflight;

    const generation = this.generation;
    const request = (async (): Promise<boolean> => {
      try {
        const response = await this.fetchCapabilities();
        if (generation !== this.generation) return this.isVirtualTryOnEnabled();
        const enabled = response?.features?.virtual_try_on_enabled === true;
        this.snapshot = { enabled, fetchedAt: this.now() };
        return enabled;
      } catch {
        if (generation === this.generation && !this.hasFreshSnapshot()) {
          this.snapshot = DISABLED;
        }
        return this.isVirtualTryOnEnabled();
      } finally {
        if (generation === this.generation) {
          this.inflight = null;
        }
      }
    })();

    this.inflight = request;
    return request;
  }

  /** Refresh only when there is no fresh snapshot. */
  async ensureFresh(): Promise<boolean> {
    if (this.hasFreshSnapshot()) return this.isVirtualTryOnEnabled();
    return this.refresh();
  }
}

let singleton = new FeatureFlagClient();

export function getFeatureFlagClient(): FeatureFlagClient {
  return singleton;
}

/** Test seam: replace the singleton (pass `null` to restore the default). */
export function __setFeatureFlagClientForTests(next: FeatureFlagClient | null): void {
  singleton = next ?? new FeatureFlagClient();
}

/**
 * React hook for the try-on flag. Starts from the synchronous cache (false on a
 * cold load), then refreshes once. Unmounting ignores the late result.
 */
export function useVirtualTryOnFlag(): { enabled: boolean; checking: boolean } {
  const client = getFeatureFlagClient();
  const [enabled, setEnabled] = useState<boolean>(() =>
    client.isVirtualTryOnEnabled()
  );
  const [checking, setChecking] = useState<boolean>(!client.hasFreshSnapshot());

  useEffect(() => {
    let active = true;
    setEnabled(client.isVirtualTryOnEnabled());
    const needsRefresh = !client.hasFreshSnapshot();
    setChecking(needsRefresh);
    if (!needsRefresh) return () => { active = false; };

    client
      .ensureFresh()
      .then((value) => {
        if (active) setEnabled(value);
      })
      .catch(() => {
        if (active) setEnabled(false);
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [client]);

  return { enabled, checking };
}

/** Imperative invalidation for logout / account switch. */
export function resetVirtualTryOnFlag(): void {
  singleton.invalidate();
}

/** Test helper: await the hook's refresh deterministically. */
export const __refreshFeatureFlagsForTests = (): Promise<boolean> =>
  getFeatureFlagClient().refresh();
