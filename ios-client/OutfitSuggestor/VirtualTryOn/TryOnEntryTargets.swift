//
//  TryOnEntryTargets.swift
//  OutfitSuggestor
//
//  Virtual Dressing Room — which wardrobe items a suggestion can be tried on
//  with. Mirrors `frontend/src/virtualTryOn/entryTargets.ts`.
//
//  Suggestions do not always carry `shirt_id` / `trouser_id`; the AI and
//  wardrobe-only paths often leave them nil while `matching_wardrobe_items`
//  still holds the real pieces. Falling back to the first matched item keeps the
//  "Try on" entry available for outfits that do reference the wardrobe.
//

import Foundation

struct TryOnTargets: Equatable {
    let shirtID: Int?
    let trouserID: Int?

    static let none = TryOnTargets(shirtID: nil, trouserID: nil)

    var hasAny: Bool { shirtID != nil || trouserID != nil }

    /// Deep link for the dressing room, or `nil` when there is nothing to wear.
    var deepLink: URL? {
        guard hasAny else { return nil }
        var components = URLComponents()
        components.scheme = "tryon"
        components.host = ""
        var items: [URLQueryItem] = []
        if let shirtID { items.append(URLQueryItem(name: "shirt", value: String(shirtID))) }
        if let trouserID { items.append(URLQueryItem(name: "trouser", value: String(trouserID))) }
        components.queryItems = items
        return components.url
    }
}

enum TryOnEntryTargets {
    private static func isValid(_ id: Int?) -> Bool {
        guard let id else { return false }
        return id > 0
    }

    private static func firstMatched(
        _ items: [MatchingWardrobeItem]?
    ) -> Int? {
        items?.first(where: { isValid($0.id) })?.id
    }

    static func resolve(_ suggestion: OutfitSuggestion?) -> TryOnTargets {
        guard let suggestion else { return .none }
        let shirt = isValid(suggestion.shirt_id)
            ? suggestion.shirt_id
            : firstMatched(suggestion.matching_wardrobe_items?.shirt)
        let trouser = isValid(suggestion.trouser_id)
            ? suggestion.trouser_id
            : firstMatched(suggestion.matching_wardrobe_items?.trouser)
        return TryOnTargets(shirtID: shirt, trouserID: trouser)
    }
}
