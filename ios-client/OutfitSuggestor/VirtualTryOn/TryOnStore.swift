//
//  TryOnStore.swift
//  OutfitSuggestor
//
//  Virtual Dressing Room — account-scoped local storage. Mirrors
//  `frontend/src/virtualTryOn/storage.ts`.
//
//  Privacy rules:
//  - Every key and file lives under `tryon:v1:<accountID>:` / `<accountID>/`.
//  - Body profiles are session-only unless the user explicitly opts in.
//  - Prepared garment blobs are LRU-bounded and contain no body imagery.
//  - `deleteAll` works even when the feature flag is off, so support/privacy
//    requests can always purge local data.
//  - Nothing here touches the network.
//

import Foundation

struct TryOnBodyProfile: Codable, Equatable {
    var schemaVersion: Int
    var localProfileId: String
    var width: Int
    var height: Int
    /// Opaque local handle — never a server path or URL.
    var imageRef: String
    var landmarks: TryOnLandmarkMap
    var poseModelVersion: String
    var maskModelVersion: String
    var createdAt: Double
}

struct TryOnPreparedRecord: Codable, Equatable {
    var id: String
    var wardrobeItemID: Int
    var category: GarmentCategory
    var algorithmVersion: String
    var schemaVersion: Int
    var byteCount: Int
    var lastUsedAt: Double
    var anchors: TryOnAnchorMap
}

protocol TryOnKeyValueStore: AnyObject {
    func data(forKey key: String) -> Data?
    func set(_ data: Data?, forKey key: String)
    func keys() -> [String]
}

final class TryOnUserDefaultsStore: TryOnKeyValueStore {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func data(forKey key: String) -> Data? {
        defaults.data(forKey: key)
    }

    func set(_ data: Data?, forKey key: String) {
        if let data {
            defaults.set(data, forKey: key)
        } else {
            defaults.removeObject(forKey: key)
        }
    }

    func keys() -> [String] {
        defaults.dictionaryRepresentation().keys.filter { $0.hasPrefix("tryon:") }
    }
}

final class TryOnMemoryKeyValueStore: TryOnKeyValueStore {
    private var storage: [String: Data] = [:]

    func data(forKey key: String) -> Data? { storage[key] }
    func set(_ data: Data?, forKey key: String) { storage[key] = data }
    func keys() -> [String] { Array(storage.keys) }
}

final class TryOnFileStore {
    let directory: URL
    private let fileManager: FileManager

    init(accountID: Int, baseDirectory: URL? = nil, fileManager: FileManager = .default) throws {
        self.fileManager = fileManager
        let root: URL
        if let baseDirectory {
            root = baseDirectory
        } else {
            root = try fileManager.url(
                for: .cachesDirectory,
                in: .userDomainMask,
                appropriateFor: nil,
                create: true
            )
        }
        directory = root
            .appendingPathComponent("TryOn", isDirectory: true)
            .appendingPathComponent(String(accountID), isDirectory: true)
        try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    private func url(for id: String) -> URL {
        directory.appendingPathComponent(id).appendingPathExtension("bin")
    }

    func write(_ data: Data, id: String) throws {
        try data.write(to: url(for: id), options: .atomic)
    }

    func read(id: String) -> Data? {
        try? Data(contentsOf: url(for: id))
    }

    func delete(id: String) {
        try? fileManager.removeItem(at: url(for: id))
    }

    func removeAll() {
        try? fileManager.removeItem(at: directory)
    }
}

enum TryOnStoreError: Error, Equatable {
    case encodingFailed
    case blobMissing
}

final class TryOnStore {
    static let schemaVersion = 1
    static let algorithmVersion = "v1-chroma"
    static let maxCacheBytes = 100 * 1024 * 1024
    static let keyPrefix = "tryon:v1:"

    let accountID: Int
    private let keyValue: TryOnKeyValueStore
    private let files: TryOnFileStore?
    private let now: () -> Date
    private let maxCacheBytes: Int
    private var sessionBodyProfile: TryOnBodyProfile?

    init(
        accountID: Int,
        keyValue: TryOnKeyValueStore = TryOnUserDefaultsStore(),
        files: TryOnFileStore? = nil,
        maxCacheBytes: Int = TryOnStore.maxCacheBytes,
        now: @escaping () -> Date = Date.init
    ) {
        self.accountID = accountID
        self.keyValue = keyValue
        self.files = files ?? (try? TryOnFileStore(accountID: accountID))
        self.maxCacheBytes = maxCacheBytes
        self.now = now
    }

    private var prefix: String { "\(Self.keyPrefix)\(accountID):" }
    private var persistKey: String { "\(prefix)settings:persistBodyProfile" }
    private var bodyProfileKey: String { "\(prefix)bodyProfile" }
    private var indexKey: String { "\(prefix)prepared:index" }
    private func blobKey(_ id: String) -> String { "\(prefix)prepared:\(id)" }

    var isPersistingBodyProfile: Bool {
        keyValue.data(forKey: persistKey).map { $0 == Data([1]) } ?? false
    }

    /// Opt-in toggle. Turning it off deletes any persisted profile immediately and
    /// keeps only the in-memory session copy.
    func setPersistBodyProfile(_ persist: Bool) {
        keyValue.set(persist ? Data([1]) : nil, forKey: persistKey)
        if !persist {
            keyValue.set(nil, forKey: bodyProfileKey)
        }
    }

    func saveBodyProfile(_ profile: TryOnBodyProfile?) {
        sessionBodyProfile = profile
        guard isPersistingBodyProfile, let profile else {
            keyValue.set(nil, forKey: bodyProfileKey)
            return
        }
        keyValue.set(try? JSONEncoder().encode(profile), forKey: bodyProfileKey)
    }

    func loadBodyProfile() -> TryOnBodyProfile? {
        if let sessionBodyProfile { return sessionBodyProfile }
        guard isPersistingBodyProfile,
              let data = keyValue.data(forKey: bodyProfileKey),
              let profile = try? JSONDecoder().decode(TryOnBodyProfile.self, from: data) else {
            return nil
        }
        return profile
    }

    // MARK: - Prepared garments

    func preparedRecords() -> [TryOnPreparedRecord] {
        guard let data = keyValue.data(forKey: indexKey),
              let records = try? JSONDecoder().decode([TryOnPreparedRecord].self, from: data) else {
            return []
        }
        return records
    }

    private func writeIndex(_ records: [TryOnPreparedRecord]) throws {
        keyValue.set(try JSONEncoder().encode(records), forKey: indexKey)
    }

    func storePreparedGarment(
        id: String,
        data: Data,
        anchors: TryOnAnchorMap,
        wardrobeItemID: Int,
        category: GarmentCategory
    ) throws {
        if let files {
            try files.write(data, id: id)
        } else {
            keyValue.set(data, forKey: blobKey(id))
        }
        let record = TryOnPreparedRecord(
            id: id,
            wardrobeItemID: wardrobeItemID,
            category: category,
            algorithmVersion: Self.algorithmVersion,
            schemaVersion: Self.schemaVersion,
            byteCount: data.count,
            lastUsedAt: now().timeIntervalSince1970 * 1000,
            anchors: anchors
        )
        var records = preparedRecords().filter { $0.id != id }
        records.append(record)
        var total = records.reduce(0) { $0 + $1.byteCount }
        // Least recently used first; evict until the cache is within budget.
        for candidate in records.sorted(by: { $0.lastUsedAt < $1.lastUsedAt })
        where total > maxCacheBytes {
            files?.delete(id: candidate.id)
            keyValue.set(nil, forKey: blobKey(candidate.id))
            records.removeAll { $0.id == candidate.id }
            total -= candidate.byteCount
        }
        try writeIndex(records)
    }

    /// Reads a prepared blob and refreshes its LRU timestamp.
    func loadPreparedGarment(id: String) -> (record: TryOnPreparedRecord, data: Data)? {
        var records = preparedRecords()
        guard let index = records.firstIndex(where: { $0.id == id }) else { return nil }
        let data: Data?
        if let files {
            data = files.read(id: id)
        } else {
            data = keyValue.data(forKey: blobKey(id))
        }
        guard let data else { return nil }
        records[index].lastUsedAt = now().timeIntervalSince1970 * 1000
        try? writeIndex(records)
        return (records[index], data)
    }

    func deletePreparedGarment(id: String) {
        files?.delete(id: id)
        keyValue.set(nil, forKey: blobKey(id))
        var records = preparedRecords()
        records.removeAll { $0.id == id }
        try? writeIndex(records)
    }

    /// Deletes every try-on key and file for this account, including the body
    /// profile. Safe to call when the feature flag is off.
    func deleteAll() {
        sessionBodyProfile = nil
        files?.removeAll()
        for key in keyValue.keys() where key.hasPrefix(prefix) {
            keyValue.set(nil, forKey: key)
        }
    }

    /// Support/privacy escape hatch: purge every account's local try-on data.
    static func purgeAllAccounts(
        keyValue: TryOnKeyValueStore,
        baseDirectory: URL? = nil
    ) {
        for key in keyValue.keys() where key.hasPrefix(keyPrefix) {
            keyValue.set(nil, forKey: key)
        }
        if let baseDirectory {
            let root = baseDirectory.appendingPathComponent("TryOn", isDirectory: true)
            try? FileManager.default.removeItem(at: root)
        }
    }
}
