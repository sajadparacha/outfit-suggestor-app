//
//  TryOnContracts.swift
//  OutfitSuggestor
//
//  Virtual Dressing Room — canonical domain contracts (schema v1).
//  Mirrors `frontend/src/virtualTryOn/contracts.ts`.
//
//  Coordinates are orientation-normalised, unmirrored, x→right, y→down,
//  normalised to [0,1] with the pixel origin at the top-left. Anatomical
//  left/right always refer to the subject, never the screen.
//

import Foundation

enum GarmentCategory: String, Codable, CaseIterable, Equatable {
    case tee
    case polo
    case closedShirt = "closed_shirt"
    case trousers
}

let tryOnSchemaVersion = 1

let requiredTryOnCategories: [GarmentCategory] = [.tee, .polo, .closedShirt, .trousers]
let upperBodyCategories: [GarmentCategory] = [.tee, .polo, .closedShirt]

let teeAnchorNames: [String] = [
    "collarCenter",
    "leftShoulder",
    "rightShoulder",
    "leftSleeveEnd",
    "rightSleeveEnd",
    "leftUnderarm",
    "rightUnderarm",
    "leftHem",
    "rightHem"
]

let trousersAnchorNames: [String] = [
    "waistLeft",
    "waistRight",
    "crotch",
    "leftKneeOuter",
    "leftKneeInner",
    "rightKneeInner",
    "rightKneeOuter",
    "leftHemOuter",
    "leftHemInner",
    "rightHemInner",
    "rightHemOuter"
]

let bodyLandmarkNames: [String] = [
    "nose",
    "leftShoulder",
    "rightShoulder",
    "leftElbow",
    "rightElbow",
    "leftWrist",
    "rightWrist",
    "leftHip",
    "rightHip",
    "leftKnee",
    "rightKnee",
    "leftAnkle",
    "rightAnkle"
]

/// A normalised image point. `confidence` is omitted when the provider cannot
/// report one — it must never be fabricated as 1.
struct TryOnPoint: Equatable, Codable {
    var x: Double
    var y: Double
    var confidence: Double?

    init(x: Double, y: Double, confidence: Double? = nil) {
        self.x = x
        self.y = y
        self.confidence = confidence
    }
}

typealias TryOnAnchorMap = [String: TryOnPoint]
typealias TryOnLandmarkMap = [String: TryOnPoint]

struct TryOnAdjustment: Equatable {
    var offsetX: Double
    var offsetY: Double
    var scale: Double
    var rotation: Double
    var shoulderScale: Double
    var waistScale: Double
    var lengthScale: Double

    static let neutral = TryOnAdjustment(
        offsetX: 0,
        offsetY: 0,
        scale: 1,
        rotation: 0,
        shoulderScale: 1,
        waistScale: 1,
        lengthScale: 1
    )
}

/// Typed failure codes. Each maps to an explicit recovery path on the client.
enum TryOnErrorCode: String, Codable, Equatable {
    case disabled
    case unsupportedDevice = "unsupported_device"
    case unsupportedCategory = "unsupported_category"
    case unsupportedPose = "unsupported_pose"
    case noPerson = "no_person"
    case multiplePersons = "multiple_persons"
    case invalidImage = "invalid_image"
    case assetUnavailable = "asset_unavailable"
    case maskFailed = "mask_failed"
    case lowConfidenceAnchors = "low_confidence_anchors"
    case coverageIncompatible = "coverage_incompatible"
    case memoryLimit = "memory_limit"
    case cacheFailure = "cache_failure"
    case cancelled
    case exportFailed = "export_failed"
}

struct TryOnError: Error, Equatable {
    let code: TryOnErrorCode
    let message: String
}

/// Required anchors for a category. Unsupported categories return an empty list.
func requiredAnchors(for category: GarmentCategory) -> [String] {
    switch category {
    case .trousers:
        return trousersAnchorNames
    case .tee, .polo, .closedShirt:
        return teeAnchorNames
    }
}
