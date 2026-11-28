//
//  FeatureFlagService.swift
//  OutfitSuggestor
//
//  Client-side feature flags for the Virtual Dressing Room.
//
//  Contract (mirrors `frontend/src/services/featureFlags.ts`):
//  - Fail closed: missing key, invalid body, HTTP error, network error → disabled.
//  - 5-minute TTL. Inside the TTL the last valid state may be used offline.
//  - After the TTL the flag reads as disabled.
//  - Logout / account switch invalidates the cache; an in-flight response from the
//    previous account is discarded and can never re-enable the feature.
//  - The flag is never persisted to disk: a relaunch re-fetches it.
//

import Foundation

/// Decoded `GET /api/capabilities` payload. Every key is optional so an older or
/// newer server can never fail decoding; absence means `false`.
struct CapabilityFlags: Decodable, Equatable {
    let virtualTryOnEnabled: Bool?

    enum CodingKeys: String, CodingKey {
        case virtualTryOnEnabled = "virtual_try_on_enabled"
    }
}

struct CapabilityResponse: Decodable, Equatable {
    let features: CapabilityFlags?
}

protocol CapabilityFetching {
    func fetchCapabilities() async throws -> CapabilityResponse
}

/// Adapter so the flag service does not depend on APIService directly in tests.
struct APIServiceCapabilityFetcher: CapabilityFetching {
    let service: APIService

    init(service: APIService = .shared) {
        self.service = service
    }

    func fetchCapabilities() async throws -> CapabilityResponse {
        try await service.getCapabilities()
    }
}

final class FeatureFlagService {
    static let shared = FeatureFlagService()

    /// Matches the web client (`FEATURE_FLAG_TTL_MS`).
    static let cacheTTLSeconds: TimeInterval = 5 * 60

    private let lock = NSLock()
    private var enabled = false
    private var fetchedAt: Date?
    private var generation = 0
    private var inflight: Task<Bool, Never>?

    private let fetcher: CapabilityFetching
    private let now: () -> Date
    private let ttl: TimeInterval

    init(
        fetcher: CapabilityFetching = APIServiceCapabilityFetcher(),
        now: @escaping () -> Date = Date.init,
        ttl: TimeInterval = FeatureFlagService.cacheTTLSeconds
    ) {
        self.fetcher = fetcher
        self.now = now
        self.ttl = ttl
    }

    /// Synchronous cached read. Never performs network I/O.
    var isVirtualTryOnEnabled: Bool {
        lock.lock()
        defer { lock.unlock() }
        return isEnabledLocked()
    }

    /// True when a successful fetch happened and its TTL has not elapsed.
    var hasFreshSnapshot: Bool {
        lock.lock()
        defer { lock.unlock() }
        return hasFreshSnapshotLocked()
    }

    /// Drop cached state and ignore any in-flight response for the old account.
    func invalidate() {
        lock.lock()
        defer { lock.unlock() }
        generation += 1
        enabled = false
        fetchedAt = nil
        inflight = nil
    }

    /// Fetch capabilities, sharing one request between concurrent callers.
    @discardableResult
    func refresh() async -> Bool {
        lock.lock()
        if let existing = inflight {
            lock.unlock()
            return await existing.value
        }
        let requestGeneration = generation
        let task = Task<Bool, Never> { [weak self] in
            guard let self else { return false }
            do {
                let response = try await self.fetcher.fetchCapabilities()
                return self.apply(response, generation: requestGeneration)
            } catch {
                return self.handleFailure(generation: requestGeneration)
            }
        }
        inflight = task
        lock.unlock()

        let value = await task.value

        lock.lock()
        if generation == requestGeneration {
            inflight = nil
        }
        lock.unlock()
        return value
    }

    /// Refresh only when there is no fresh snapshot.
    @discardableResult
    func ensureFresh() async -> Bool {
        if hasFreshSnapshot {
            return isVirtualTryOnEnabled
        }
        return await refresh()
    }

    // MARK: - Private

    private func apply(_ response: CapabilityResponse, generation requestGeneration: Int) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard requestGeneration == generation else { return isEnabledLocked() }
        let next = response.features?.virtualTryOnEnabled == true
        enabled = next
        fetchedAt = now()
        return next
    }

    private func handleFailure(generation requestGeneration: Int) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard requestGeneration == generation else { return isEnabledLocked() }
        if !hasFreshSnapshotLocked() {
            enabled = false
            fetchedAt = nil
        }
        return isEnabledLocked()
    }

    private func isEnabledLocked() -> Bool {
        guard let fetchedAt else { return false }
        guard now().timeIntervalSince(fetchedAt) <= ttl else { return false }
        return enabled
    }

    private func hasFreshSnapshotLocked() -> Bool {
        guard let fetchedAt else { return false }
        return now().timeIntervalSince(fetchedAt) <= ttl
    }
}
