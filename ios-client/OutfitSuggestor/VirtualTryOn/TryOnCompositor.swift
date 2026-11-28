//
//  TryOnCompositor.swift
//  OutfitSuggestor
//
//  Virtual Dressing Room — deterministic compositing plan: layer order, protected
//  foreground regions and base-photo compatibility. Mirrors
//  `frontend/src/virtualTryOn/compositor.ts`. No rendering here; platform code
//  consumes the plan.
//

import Foundation

enum TryOnLayerKind: String, CaseIterable, Equatable {
    case trousers
    case upper
    case outerwear
    case protected
}

struct TryOnLayer: Equatable {
    let kind: TryOnLayerKind
    let garmentId: Int?
}

/// Normalised rectangle in the schema-v1 coordinate space.
struct TryOnNormRect: Equatable {
    var x: Double
    var y: Double
    var width: Double
    var height: Double
}

enum TryOnCompositor {
    static let layerOrder: [TryOnLayerKind] = [.trousers, .upper, .outerwear, .protected]

    static func orderLayers(_ layers: [TryOnLayer]) -> [TryOnLayer] {
        layers.enumerated()
            .sorted { lhs, rhs in
                let l = layerOrder.firstIndex(of: lhs.element.kind) ?? Int.max
                let r = layerOrder.firstIndex(of: rhs.element.kind) ?? Int.max
                return l == r ? lhs.offset < rhs.offset : l < r
            }
            .map(\.element)
    }

    static func clampRect(_ rect: TryOnNormRect) -> TryOnNormRect {
        let x = max(0, min(1, rect.x))
        let y = max(0, min(1, rect.y))
        let width = max(0, min(1 - x, rect.width))
        let height = max(0, min(1 - y, rect.height))
        return TryOnNormRect(x: x, y: y, width: width, height: height)
    }

    /// Conservative regions that must never be repainted: the head/hair block
    /// around the nose and the hands near the wrists. Derived from pose landmarks
    /// only; no biometric template is created or stored.
    static func buildProtectedRegions(_ landmarks: TryOnLandmarkMap) -> [TryOnNormRect] {
        var regions: [TryOnNormRect] = []
        if let nose = landmarks["nose"],
           let leftShoulder = landmarks["leftShoulder"],
           let rightShoulder = landmarks["rightShoulder"] {
            let dx = rightShoulder.x - leftShoulder.x
            let dy = rightShoulder.y - leftShoulder.y
            let shoulderSpan = (dx * dx + dy * dy).squareRoot()
            let size = max(0.06, shoulderSpan * 1.1)
            regions.append(clampRect(TryOnNormRect(x: nose.x - size / 2, y: nose.y - size * 0.8, width: size, height: size)))
        }
        for key in ["leftWrist", "rightWrist"] {
            guard let wrist = landmarks[key] else { continue }
            let size = 0.06
            regions.append(clampRect(TryOnNormRect(x: wrist.x - size / 2, y: wrist.y - size / 2, width: size, height: size)))
        }
        return regions
    }

    static func rectContains(_ rect: TryOnNormRect, _ point: TryOnPoint) -> Bool {
        point.x >= rect.x &&
            point.x <= rect.x + rect.width &&
            point.y >= rect.y &&
            point.y <= rect.y + rect.height
    }

    static func isProtected(_ point: TryOnPoint, regions: [TryOnNormRect]) -> Bool {
        regions.contains { rectContains($0, point) }
    }

    struct CoverageAssessment: Equatable {
        let evaluated: Bool
        let compatible: Bool
        let excess: Double
        let reason: String
    }

    /// Reject a base photo whose existing clothing extends well beyond the new
    /// garment. Without a semantic clothing mask this cannot run, and callers must
    /// apply stricter pose/photo rules (documented limitation).
    static func assessCoverageCompatibility(
        existingClothing: TryOnAlphaMask?,
        garmentUnion: TryOnAlphaMask,
        tolerance: Double = 0.15
    ) throws -> CoverageAssessment {
        guard let existing = existingClothing else {
            return CoverageAssessment(evaluated: false, compatible: true, excess: 0, reason: "no_semantic_mask")
        }
        let excess = try TryOnMask.uncoveredFraction(inner: existing, outer: garmentUnion)
        if excess <= tolerance {
            return CoverageAssessment(evaluated: true, compatible: true, excess: excess, reason: "ok")
        }
        return CoverageAssessment(
            evaluated: true,
            compatible: false,
            excess: excess,
            reason: "old_clothing_exceeds_new_garment"
        )
    }

    static func assertCoverageCompatible(_ assessment: CoverageAssessment) throws {
        if assessment.evaluated && !assessment.compatible {
            throw TryOnError(
                code: .coverageIncompatible,
                message: "Your current clothing covers more than this item would; choose a base photo that matches."
            )
        }
    }

    /// Shoulder-midpoint / hip-midpoint centreline used by the mesh projection.
    static func torsoCenterline(
        _ landmarks: TryOnLandmarkMap
    ) -> (shoulderCenter: TryOnPoint, hipCenter: TryOnPoint)? {
        guard let ls = landmarks["leftShoulder"],
              let rs = landmarks["rightShoulder"],
              let lh = landmarks["leftHip"],
              let rh = landmarks["rightHip"] else { return nil }
        return (
            TryOnPoint(x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2),
            TryOnPoint(x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2)
        )
    }
}
