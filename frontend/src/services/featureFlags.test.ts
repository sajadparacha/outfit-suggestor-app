/**
 * Feature-flag client tests (Virtual Dressing Room gate).
 *
 * These assert the Phase B contract: default off, fail closed, 5-minute TTL,
 * offline behaviour, coalescing, and account-switch safety.
 */
import { FeatureFlagClient, FEATURE_FLAG_TTL_MS } from './featureFlags';
import { CapabilitiesResponse } from '../models/CapabilityModels';

function makeClient(
  fetchImpl: () => Promise<CapabilitiesResponse>,
  clock: { now: number }
) {
  return new FeatureFlagClient(fetchImpl, () => clock.now);
}

const enabledBody: CapabilitiesResponse = {
  features: { virtual_try_on_enabled: true },
};
const disabledBody: CapabilitiesResponse = {
  features: { virtual_try_on_enabled: false },
};

describe('FeatureFlagClient', () => {
  it('is disabled before any fetch and never calls the network on read', () => {
    const fetchImpl = jest.fn<Promise<CapabilitiesResponse>, []>();
    const client = makeClient(fetchImpl, { now: 1_000 });

    expect(client.isVirtualTryOnEnabled()).toBe(false);
    expect(client.hasFreshSnapshot()).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('enables only for an explicit boolean true', async () => {
    const clock = { now: 1_000 };
    const client = makeClient(async () => enabledBody, clock);

    await expect(client.refresh()).resolves.toBe(true);
    expect(client.isVirtualTryOnEnabled()).toBe(true);
  });

  it.each<[string, CapabilitiesResponse]>([
    ['missing features', {}],
    ['null features', { features: null }],
    ['missing key', { features: {} }],
    ['string "true"', { features: { virtual_try_on_enabled: 'true' as unknown as boolean } }],
    ['number 1', { features: { virtual_try_on_enabled: 1 as unknown as boolean } }],
  ])('fails closed for %s', async (_label, body) => {
    const client = makeClient(async () => body, { now: 1_000 });
    await expect(client.refresh()).resolves.toBe(false);
    expect(client.isVirtualTryOnEnabled()).toBe(false);
  });

  it('fails closed when the request rejects', async () => {
    const client = makeClient(async () => {
      throw new Error('offline');
    }, { now: 1_000 });

    await expect(client.refresh()).resolves.toBe(false);
    expect(client.isVirtualTryOnEnabled()).toBe(false);
  });

  it('expires after the TTL even while holding an enabled snapshot', async () => {
    const clock = { now: 1_000 };
    const client = makeClient(async () => enabledBody, clock);

    await client.refresh();
    expect(client.isVirtualTryOnEnabled()).toBe(true);

    clock.now += FEATURE_FLAG_TTL_MS;
    // Still exactly at the boundary → valid.
    expect(client.isVirtualTryOnEnabled()).toBe(true);

    clock.now += 1;
    // Past the TTL → disabled, even though the snapshot was enabled.
    expect(client.isVirtualTryOnEnabled()).toBe(false);
    expect(client.hasFreshSnapshot()).toBe(false);
  });

  it('keeps a fresh enabled state when an offline refresh fails inside the TTL', async () => {
    const clock = { now: 1_000 };
    let fail = false;
    const client = makeClient(async () => {
      if (fail) throw new Error('offline');
      return enabledBody;
    }, clock);

    await client.refresh();
    fail = true;
    clock.now += 60_000; // still inside TTL

    await expect(client.refresh()).resolves.toBe(true);
    expect(client.isVirtualTryOnEnabled()).toBe(true);
  });

  it('coalesces concurrent refreshes into one request', async () => {
    let resolveFetch!: (value: CapabilitiesResponse) => void;
    const fetchImpl = jest.fn(
      () => new Promise<CapabilitiesResponse>((resolve) => { resolveFetch = resolve; })
    );
    const client = makeClient(fetchImpl, { now: 1_000 });

    const first = client.refresh();
    const second = client.refresh();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    resolveFetch(enabledBody);
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
  });

  it('discards an in-flight response after invalidate (account switch)', async () => {
    let resolveFetch!: (value: CapabilitiesResponse) => void;
    const client = makeClient(
      () => new Promise<CapabilitiesResponse>((resolve) => { resolveFetch = resolve; }),
      { now: 1_000 }
    );

    const pending = client.refresh();
    client.invalidate(); // e.g. logout
    resolveFetch(enabledBody);

    await expect(pending).resolves.toBe(false);
    expect(client.isVirtualTryOnEnabled()).toBe(false);
  });

  it('ignores a late failure from a previous account', async () => {
    let rejectFetch!: (reason: Error) => void;
    const client = makeClient(
      () => new Promise<CapabilitiesResponse>((_resolve, reject) => { rejectFetch = reject; }),
      { now: 1_000 }
    );

    const pending = client.refresh();
    client.invalidate();
    rejectFetch(new Error('stale'));

    await expect(pending).resolves.toBe(false);
    expect(client.hasFreshSnapshot()).toBe(false);
  });

  it('ensureFresh does not re-fetch inside the TTL', async () => {
    const fetchImpl = jest.fn(async () => enabledBody);
    const clock = { now: 1_000 };
    const client = makeClient(fetchImpl, clock);

    await client.ensureFresh();
    await client.ensureFresh();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('re-fetches after the TTL', async () => {
    const fetchImpl = jest.fn(async () => disabledBody);
    const clock = { now: 1_000 };
    const client = makeClient(fetchImpl, clock);

    await client.ensureFresh();
    clock.now += FEATURE_FLAG_TTL_MS + 1;
    await client.ensureFresh();

    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
