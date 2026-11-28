/** Additive server feature flags (Virtual Dressing Room). */

export interface FeatureFlags {
  virtual_try_on_enabled: boolean;
}

/**
 * Older/newer servers may omit keys, so `features` is partial and every consumer
 * must treat a missing key as `false`.
 */
export interface CapabilitiesResponse {
  features?: Partial<FeatureFlags> | null;
}
