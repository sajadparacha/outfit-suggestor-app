import XCTest
@testable import OutfitSuggestor

// MARK: - Fakes

private final class StubCapabilityFetcher: CapabilityFetching {
    var result: Result<CapabilityResponse, Error>
    private(set) var callCount = 0

    init(result: Result<CapabilityResponse, Error>) {
        self.result = result
    }

    func fetchCapabilities() async throws -> CapabilityResponse {
        callCount += 1
        return try result.get()
    }
}

/// Suspends until `release` is called, so tests can observe in-flight behaviour.
private final class GatedCapabilityFetcher: CapabilityFetching {
    private(set) var callCount = 0
    private var continuation: CheckedContinuation<CapabilityResponse, Error>?

    func fetchCapabilities() async throws -> CapabilityResponse {
        callCount += 1
        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
        }
    }

    func release(_ response: CapabilityResponse) {
        continuation?.resume(returning: response)
        continuation = nil
    }
}

private enum StubError: Error { case offline }

private func enabledResponse() -> CapabilityResponse {
    CapabilityResponse(features: CapabilityFlags(virtualTryOnEnabled: true))
}

private func disabledResponse() -> CapabilityResponse {
    CapabilityResponse(features: CapabilityFlags(virtualTryOnEnabled: false))
}

// MARK: - Tests

final class FeatureFlagServiceTests: XCTestCase {
    private var clock = Date(timeIntervalSince1970: 1_000)

    private func makeService(
        fetcher: CapabilityFetching,
        ttl: TimeInterval = FeatureFlagService.cacheTTLSeconds
    ) -> FeatureFlagService {
        FeatureFlagService(fetcher: fetcher, now: { self.clock }, ttl: ttl)
    }

    func testDisabledBeforeAnyFetch() {
        let fetcher = StubCapabilityFetcher(result: .success(enabledResponse()))
        let service = makeService(fetcher: fetcher)

        XCTAssertFalse(service.isVirtualTryOnEnabled)
        XCTAssertFalse(service.hasFreshSnapshot)
        XCTAssertEqual(fetcher.callCount, 0, "A cached read must not touch the network")
    }

    func testExplicitTrueEnables() async {
        let service = makeService(
            fetcher: StubCapabilityFetcher(result: .success(enabledResponse()))
        )
        let value = await service.refresh()
        XCTAssertTrue(value)
        XCTAssertTrue(service.isVirtualTryOnEnabled)
    }

    func testExplicitFalseDisables() async {
        let service = makeService(
            fetcher: StubCapabilityFetcher(result: .success(disabledResponse()))
        )
        _ = await service.refresh()
        XCTAssertFalse(service.isVirtualTryOnEnabled)
    }

    func testMissingFeatureKeyIsDisabled() async throws {
        let json = Data(#"{"features":{}}"#.utf8)
        let decoded = try JSONDecoder().decode(CapabilityResponse.self, from: json)
        let service = makeService(fetcher: StubCapabilityFetcher(result: .success(decoded)))

        _ = await service.refresh()
        XCTAssertFalse(service.isVirtualTryOnEnabled)
    }

    func testNullFeaturesIsDisabled() async throws {
        let json = Data(#"{"features":null}"#.utf8)
        let decoded = try JSONDecoder().decode(CapabilityResponse.self, from: json)
        let service = makeService(fetcher: StubCapabilityFetcher(result: .success(decoded)))

        _ = await service.refresh()
        XCTAssertFalse(service.isVirtualTryOnEnabled)
    }

    func testStringTrueFailsClosed() {
        // A malformed server value must throw at decode, which the service treats as
        // a failed fetch (disabled) rather than truthy.
        let json = Data(#"{"features":{"virtual_try_on_enabled":"true"}}"#.utf8)
        XCTAssertThrowsError(try JSONDecoder().decode(CapabilityResponse.self, from: json))
    }

    func testNetworkFailureIsDisabled() async {
        let service = makeService(fetcher: StubCapabilityFetcher(result: .failure(StubError.offline)))
        let value = await service.refresh()
        XCTAssertFalse(value)
        XCTAssertFalse(service.isVirtualTryOnEnabled)
    }

    func testExpiresAfterTTL() async {
        let ttl: TimeInterval = 300
        let service = makeService(
            fetcher: StubCapabilityFetcher(result: .success(enabledResponse())),
            ttl: ttl
        )
        _ = await service.refresh()
        XCTAssertTrue(service.isVirtualTryOnEnabled)

        clock = clock.addingTimeInterval(ttl)
        XCTAssertTrue(service.isVirtualTryOnEnabled, "Boundary is still valid")

        clock = clock.addingTimeInterval(1)
        XCTAssertFalse(service.isVirtualTryOnEnabled, "Past TTL must read disabled")
        XCTAssertFalse(service.hasFreshSnapshot)
    }

    func testOfflineRefreshInsideTTLKeepsEnabled() async {
        let fetcher = StubCapabilityFetcher(result: .success(enabledResponse()))
        let service = makeService(fetcher: fetcher)
        _ = await service.refresh()

        fetcher.result = .failure(StubError.offline)
        clock = clock.addingTimeInterval(60)

        let value = await service.refresh()
        XCTAssertTrue(value)
        XCTAssertTrue(service.isVirtualTryOnEnabled)
    }

    func testConcurrentRefreshesCoalesce() async {
        let fetcher = GatedCapabilityFetcher()
        let service = makeService(fetcher: fetcher)

        let first = Task { await service.refresh() }
        let second = Task { await service.refresh() }
        try? await Task.sleep(nanoseconds: 50_000_000)

        XCTAssertEqual(fetcher.callCount, 1)
        fetcher.release(enabledResponse())

        let firstValue = await first.value
        let secondValue = await second.value
        XCTAssertTrue(firstValue)
        XCTAssertTrue(secondValue)
    }

    func testInvalidateDiscardsInFlightResponse() async {
        let fetcher = GatedCapabilityFetcher()
        let service = makeService(fetcher: fetcher)

        let pending = Task { await service.refresh() }
        try? await Task.sleep(nanoseconds: 50_000_000)

        service.invalidate() // e.g. logout while the request is in flight
        fetcher.release(enabledResponse())

        let value = await pending.value
        XCTAssertFalse(value)
        XCTAssertFalse(service.isVirtualTryOnEnabled)
    }

    func testEnsureFreshDoesNotRefetchInsideTTL() async {
        let fetcher = StubCapabilityFetcher(result: .success(disabledResponse()))
        let service = makeService(fetcher: fetcher)

        _ = await service.ensureFresh()
        _ = await service.ensureFresh()
        XCTAssertEqual(fetcher.callCount, 1)
    }

    func testEnsureFreshRefetchesAfterTTL() async {
        let fetcher = StubCapabilityFetcher(result: .success(disabledResponse()))
        let service = makeService(fetcher: fetcher)

        _ = await service.ensureFresh()
        clock = clock.addingTimeInterval(FeatureFlagService.cacheTTLSeconds + 1)
        _ = await service.ensureFresh()
        XCTAssertEqual(fetcher.callCount, 2)
    }

    func testCapabilityResponseDecodesSnakeCase() throws {
        let json = Data(#"{"features":{"virtual_try_on_enabled":true}}"#.utf8)
        let decoded = try JSONDecoder().decode(CapabilityResponse.self, from: json)
        XCTAssertEqual(decoded.features?.virtualTryOnEnabled, true)
    }
}
