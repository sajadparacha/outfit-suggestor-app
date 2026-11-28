import XCTest
@testable import OutfitSuggestor

/// Phase E/F — account-scoped local storage, opt-in persistence and purge.
final class TryOnStoreTests: XCTestCase {
    private var temporaryRoot: URL!
    private var keyValue: TryOnMemoryKeyValueStore!
    private var clock: Date!

    override func setUpWithError() throws {
        try super.setUpWithError()
        temporaryRoot = FileManager.default.temporaryDirectory
            .appendingPathComponent("TryOnStoreTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: temporaryRoot, withIntermediateDirectories: true)
        keyValue = TryOnMemoryKeyValueStore()
        clock = Date(timeIntervalSince1970: 1_000)
    }

    override func tearDownWithError() throws {
        if let temporaryRoot {
            try? FileManager.default.removeItem(at: temporaryRoot)
        }
        try super.tearDownWithError()
    }

    private func makeStore(
        accountID: Int = 7,
        maxCacheBytes: Int = TryOnStore.maxCacheBytes
    ) throws -> TryOnStore {
        let files = try TryOnFileStore(accountID: accountID, baseDirectory: temporaryRoot)
        return TryOnStore(
            accountID: accountID,
            keyValue: keyValue,
            files: files,
            maxCacheBytes: maxCacheBytes,
            now: { [weak self] in self?.clock ?? Date(timeIntervalSince1970: 1_000) }
        )
    }

    private func profile(id: String = "profile-1") -> TryOnBodyProfile {
        TryOnBodyProfile(
            schemaVersion: 1,
            localProfileId: id,
            width: 1080,
            height: 1440,
            imageRef: "local:\(id)",
            landmarks: ["nose": TryOnPoint(x: 0.5, y: 0.2)],
            poseModelVersion: "test-pose",
            maskModelVersion: "test-mask",
            createdAt: 1_000
        )
    }

    // MARK: - Body profile

    func testBodyProfileIsSessionOnlyByDefault() throws {
        let store = try makeStore()
        XCTAssertFalse(store.isPersistingBodyProfile)
        store.saveBodyProfile(profile())
        XCTAssertEqual(store.loadBodyProfile(), profile())

        let reloaded = try makeStore()
        XCTAssertNil(reloaded.loadBodyProfile(), "Body profile must not persist without opt-in")
    }

    func testOptInPersistsProfileAndOptOutDeletesIt() throws {
        let store = try makeStore()
        store.setPersistBodyProfile(true)
        XCTAssertTrue(store.isPersistingBodyProfile)
        store.saveBodyProfile(profile())

        let reloaded = try makeStore()
        XCTAssertEqual(reloaded.loadBodyProfile(), profile())

        store.setPersistBodyProfile(false)
        let afterOptOut = try makeStore()
        XCTAssertFalse(afterOptOut.isPersistingBodyProfile)
        XCTAssertNil(afterOptOut.loadBodyProfile())
    }

    // MARK: - Prepared garments

    func testPreparedGarmentRoundTripAndDelete() throws {
        let store = try makeStore()
        try store.storePreparedGarment(
            id: "item-1",
            data: Data([1, 2, 3, 4]),
            anchors: ["collarCenter": TryOnPoint(x: 0.5, y: 0.1)],
            wardrobeItemID: 42,
            category: .tee
        )
        let loaded = try XCTUnwrap(store.loadPreparedGarment(id: "item-1"))
        XCTAssertEqual(loaded.data, Data([1, 2, 3, 4]))
        XCTAssertEqual(loaded.record.wardrobeItemID, 42)
        XCTAssertEqual(loaded.record.category, .tee)
        XCTAssertEqual(loaded.record.algorithmVersion, TryOnStore.algorithmVersion)

        store.deletePreparedGarment(id: "item-1")
        XCTAssertNil(store.loadPreparedGarment(id: "item-1"))
        XCTAssertTrue(store.preparedRecords().isEmpty)
    }

    func testCacheEvictsLeastRecentlyUsedWhenOverBudget() throws {
        let store = try makeStore(maxCacheBytes: 100)
        try store.storePreparedGarment(
            id: "first",
            data: Data(repeating: 1, count: 60),
            anchors: [:],
            wardrobeItemID: 1,
            category: .tee
        )
        clock = clock.addingTimeInterval(5)
        try store.storePreparedGarment(
            id: "second",
            data: Data(repeating: 2, count: 60),
            anchors: [:],
            wardrobeItemID: 2,
            category: .trousers
        )
        XCTAssertNil(store.loadPreparedGarment(id: "first"))
        XCTAssertNotNil(store.loadPreparedGarment(id: "second"))
    }

    func testAccountsAreIsolated() throws {
        let storeA = try makeStore(accountID: 7)
        try storeA.storePreparedGarment(
            id: "item",
            data: Data([9]),
            anchors: [:],
            wardrobeItemID: 1,
            category: .tee
        )
        let storeB = try makeStore(accountID: 8)
        XCTAssertNil(storeB.loadPreparedGarment(id: "item"))
        XCTAssertTrue(storeB.preparedRecords().isEmpty)
        XCTAssertNotNil(storeA.loadPreparedGarment(id: "item"))
    }

    // MARK: - Deletion

    func testDeleteAllClearsProfilePreparedDataAndKeys() throws {
        let store = try makeStore()
        store.setPersistBodyProfile(true)
        store.saveBodyProfile(profile())
        try store.storePreparedGarment(
            id: "item",
            data: Data([5]),
            anchors: [:],
            wardrobeItemID: 1,
            category: .tee
        )

        store.deleteAll()

        XCTAssertNil(store.loadBodyProfile())
        XCTAssertTrue(store.preparedRecords().isEmpty)
        XCTAssertNil(store.loadPreparedGarment(id: "item"))
        XCTAssertFalse(keyValue.keys().contains { $0.hasPrefix("tryon:v1:7:") })
        XCTAssertFalse(store.isPersistingBodyProfile)
    }

    func testPurgeAllAccountsRemovesEveryTryOnKey() throws {
        let storeA = try makeStore(accountID: 7)
        let storeB = try makeStore(accountID: 8)
        storeA.setPersistBodyProfile(true)
        storeA.saveBodyProfile(profile())
        storeB.setPersistBodyProfile(true)
        storeB.saveBodyProfile(profile(id: "profile-2"))

        TryOnStore.purgeAllAccounts(keyValue: keyValue, baseDirectory: temporaryRoot)

        XCTAssertFalse(keyValue.keys().contains { $0.hasPrefix(TryOnStore.keyPrefix) })
        XCTAssertNil(try makeStore(accountID: 7).loadBodyProfile())
        XCTAssertNil(try makeStore(accountID: 8).loadBodyProfile())
    }
}
