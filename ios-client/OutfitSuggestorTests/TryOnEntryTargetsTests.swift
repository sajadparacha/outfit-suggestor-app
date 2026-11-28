//
//  TryOnEntryTargetsTests.swift
//  OutfitSuggestorTests
//
//  Parity with `frontend/src/virtualTryOn/entryTargets.test.ts`.
//

import XCTest
@testable import OutfitSuggestor

final class TryOnEntryTargetsTests: XCTestCase {
    private func suggestion(
        shirtID: Int?,
        trouserID: Int?,
        shirtMatches: [Int] = [],
        trouserMatches: [Int] = []
    ) throws -> OutfitSuggestion {
        let payload: [String: Any] = [
            "id": "test-\(shirtID ?? -1)-\(trouserID ?? -1)",
            "shirt": "Shirt",
            "trouser": "Trousers",
            "blazer": "",
            "shoes": "",
            "belt": "",
            "reasoning": "Reason",
            "shirt_id": shirtID as Any,
            "trouser_id": trouserID as Any,
            "matching_wardrobe_items": [
                "shirt": shirtMatches.map { ["id": $0, "category": "shirt"] },
                "trouser": trouserMatches.map { ["id": $0, "category": "trouser"] },
            ],
        ]
        let data = try JSONSerialization.data(withJSONObject: payload)
        return try JSONDecoder().decode(OutfitSuggestion.self, from: data)
    }

    func testPrefersExplicitIDs() throws {
        let targets = TryOnEntryTargets.resolve(
            try suggestion(shirtID: 12, trouserID: 34, shirtMatches: [99], trouserMatches: [98])
        )
        XCTAssertEqual(targets, TryOnTargets(shirtID: 12, trouserID: 34))
    }

    func testFallsBackToFirstMatchedItem() throws {
        let targets = TryOnEntryTargets.resolve(
            try suggestion(shirtID: nil, trouserID: nil, shirtMatches: [7, 8], trouserMatches: [21, 22])
        )
        XCTAssertEqual(targets, TryOnTargets(shirtID: 7, trouserID: 21))
    }

    func testNoTargetsWhenNothingLinked() throws {
        XCTAssertEqual(TryOnEntryTargets.resolve(try suggestion(shirtID: nil, trouserID: nil)), .none)
        XCTAssertEqual(TryOnEntryTargets.resolve(nil), .none)
        XCTAssertFalse(TryOnTargets.none.hasAny)
    }

    func testIgnoresNonPositiveIDs() throws {
        let targets = TryOnEntryTargets.resolve(
            try suggestion(shirtID: 0, trouserID: -3, shirtMatches: [0, -1, 42])
        )
        XCTAssertEqual(targets, TryOnTargets(shirtID: 42, trouserID: nil))
    }

    func testDeepLinkCarriesAvailableSlotsOnly() {
        XCTAssertEqual(
            TryOnTargets(shirtID: 3, trouserID: nil).deepLink?.absoluteString,
            "tryon://?shirt=3"
        )
        XCTAssertEqual(
            TryOnTargets(shirtID: 3, trouserID: 4).deepLink?.absoluteString,
            "tryon://?shirt=3&trouser=4"
        )
        XCTAssertNil(TryOnTargets.none.deepLink)
    }
}
