//
//  TryOnGeometry.swift
//  OutfitSuggestor
//
//  Virtual Dressing Room — deterministic geometry (schema v1).
//  Mirrors `frontend/src/virtualTryOn/geometry.ts`. Pure functions only:
//  no UIKit, no Core Graphics, no network.
//

import Foundation

enum TryOnGeometryError: Error, Equatable {
    case invalidPoint
    case nonPositiveDimensions
    case degenerateTriangle
    case missingAnchor(String)
    case invalidGrid
    case invalidStrip
}

struct TryOnUV: Equatable {
    var x: Double
    var y: Double
}

struct TryOnUVRect: Equatable {
    var x: Double
    var y: Double
    var width: Double
    var height: Double

    static let full = TryOnUVRect(x: 0, y: 0, width: 1, height: 1)
}

struct TryOnTriangle: Equatable {
    var a: TryOnPoint
    var b: TryOnPoint
    var c: TryOnPoint
}

/// Affine map: u = a*x + b*y + c, v = d*x + e*y + f.
struct TryOnAffine: Equatable {
    var a: Double
    var b: Double
    var c: Double
    var d: Double
    var e: Double
    var f: Double

    static let identity = TryOnAffine(a: 1, b: 0, c: 0, d: 0, e: 1, f: 0)

    func apply(_ p: TryOnPoint) -> TryOnPoint {
        TryOnPoint(x: a * p.x + b * p.y + c, y: d * p.x + e * p.y + f)
    }
}

struct TryOnMeshVertex: Equatable {
    var position: TryOnPoint
    var uv: TryOnUV
}

struct TryOnMesh: Equatable {
    var vertices: [TryOnMeshVertex]
    var indices: [Int]

    var triangleCount: Int { indices.count / 3 }
}

enum TryOnMeshValidationReason: String, Equatable {
    case empty
    case badIndexCount
    case outOfRangeIndex
    case invalidVertex
    case degenerateTriangle
    case inconsistentWinding
}

struct TryOnMeshValidation: Equatable {
    var ok: Bool
    var reason: TryOnMeshValidationReason?
    var triangleIndex: Int?

    static let valid = TryOnMeshValidation(ok: true, reason: nil, triangleIndex: nil)

    static func invalid(_ reason: TryOnMeshValidationReason, triangle: Int? = nil) -> TryOnMeshValidation {
        TryOnMeshValidation(ok: false, reason: reason, triangleIndex: triangle)
    }
}

struct AnchorValidationResult: Equatable {
    var ok: Bool
    var missing: [String]
    var invalid: [String]
}

struct TeeMeshParts: Equatable {
    var torso: TryOnMesh
    var leftSleeve: TryOnMesh
    var rightSleeve: TryOnMesh
}

struct TrousersMeshParts: Equatable {
    var leftLeg: TryOnMesh
    var rightLeg: TryOnMesh
}

struct AdjustmentLimits: Equatable {
    var offset: Double
    var minScale: Double
    var maxScale: Double
    var maxRotationDeg: Double
    var minStretch: Double
    var maxStretch: Double

    static let standard = AdjustmentLimits(
        offset: 0.1,
        minScale: 0.75,
        maxScale: 1.25,
        maxRotationDeg: 15,
        minStretch: 0.8,
        maxStretch: 1.2
    )
}

enum TryOnGeometry {
    static let epsilon: Double = 1e-9
    static let minTriangleArea: Double = 1e-6

    // MARK: - Points

    static func isValid(_ point: TryOnPoint?) -> Bool {
        guard let point else { return false }
        guard point.x.isFinite, point.y.isFinite else { return false }
        if let confidence = point.confidence {
            guard confidence.isFinite, confidence >= 0, confidence <= 1 else { return false }
        }
        return true
    }

    static func clamp01(_ value: Double) -> Double {
        guard value.isFinite else { return 0 }
        return min(1, max(0, value))
    }

    static func lerp(_ a: Double, _ b: Double, _ t: Double) -> Double {
        a + (b - a) * t
    }

    static func lerpPoint(_ a: TryOnPoint, _ b: TryOnPoint, _ t: Double) -> TryOnPoint {
        TryOnPoint(x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t))
    }

    /// Bilinear interpolation inside a quad ordered TL, TR, BR, BL.
    static func bilinear(tl: TryOnPoint, tr: TryOnPoint, br: TryOnPoint, bl: TryOnPoint, u: Double, v: Double) -> TryOnPoint {
        let top = lerpPoint(tl, tr, u)
        let bottom = lerpPoint(bl, br, u)
        return lerpPoint(top, bottom, v)
    }

    /// Pixel → normalised, clamped to [0,1].
    static func normalize(pixel: TryOnPoint, width: Double, height: Double) throws -> TryOnPoint {
        guard width > 0, height > 0 else { throw TryOnGeometryError.nonPositiveDimensions }
        guard isValid(pixel) else { throw TryOnGeometryError.invalidPoint }
        return TryOnPoint(
            x: clamp01(pixel.x / width),
            y: clamp01(pixel.y / height),
            confidence: pixel.confidence
        )
    }

    /// Normalised → pixel (top-left origin).
    static func denormalize(_ point: TryOnPoint, width: Double, height: Double) throws -> TryOnPoint {
        guard isValid(point) else { throw TryOnGeometryError.invalidPoint }
        return TryOnPoint(x: point.x * width, y: point.y * height)
    }

    /// Apple Vision uses lower-left-normalised coordinates. Convert once, here.
    static func visionToTopLeft(_ point: TryOnPoint) throws -> TryOnPoint {
        guard isValid(point) else { throw TryOnGeometryError.invalidPoint }
        return TryOnPoint(x: point.x, y: 1 - point.y, confidence: point.confidence)
    }

    /// Orientation-normalise EXIF. Mirroring is always removed so anatomical
    /// left stays left. Matches the web implementation exactly.
    static func normalizeExif(_ point: TryOnPoint, orientation: Int) throws -> TryOnPoint {
        guard isValid(point) else { throw TryOnGeometryError.invalidPoint }
        let x = point.x
        let y = point.y
        var nx = x
        var ny = y
        switch orientation {
        case 2:
            nx = 1 - x
        case 3:
            nx = 1 - x
            ny = 1 - y
        case 4:
            ny = 1 - y
        case 5:
            nx = y
            ny = x
        case 6:
            nx = 1 - y
            ny = x
        case 7:
            nx = 1 - y
            ny = 1 - x
        case 8:
            nx = y
            ny = 1 - x
        default:
            break
        }
        return TryOnPoint(x: clamp01(nx), y: clamp01(ny), confidence: point.confidence)
    }

    // MARK: - Triangles and affine

    static func signedArea(_ t: TryOnTriangle) -> Double {
        ((t.b.x - t.a.x) * (t.c.y - t.a.y) - (t.c.x - t.a.x) * (t.b.y - t.a.y)) / 2
    }

    static func isDegenerate(_ t: TryOnTriangle, minArea: Double = TryOnGeometry.minTriangleArea) -> Bool {
        guard isValid(t.a), isValid(t.b), isValid(t.c) else { return true }
        return abs(signedArea(t)) < minArea
    }

    static func affine(from src: TryOnTriangle, to dst: TryOnTriangle) -> TryOnAffine? {
        guard !isDegenerate(src), !isDegenerate(dst) else { return nil }

        let s0 = src.a, s1 = src.b, s2 = src.c
        let d0 = dst.a, d1 = dst.b, d2 = dst.c

        let det = s0.x * (s1.y - s2.y) - s0.y * (s1.x - s2.x) + (s1.x * s2.y - s2.x * s1.y)
        guard abs(det) >= epsilon else { return nil }

        let a = (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) / det
        let b = (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) / det
        let c = (d0.x * (s1.x * s2.y - s2.x * s1.y)
                 + d1.x * (s2.x * s0.y - s0.x * s2.y)
                 + d2.x * (s0.x * s1.y - s1.x * s0.y)) / det

        let d = (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) / det
        let e = (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) / det
        let f = (d0.y * (s1.x * s2.y - s2.x * s1.y)
                 + d1.y * (s2.x * s0.y - s0.x * s2.y)
                 + d2.y * (s0.x * s1.y - s1.x * s0.y)) / det

        let values = [a, b, c, d, e, f]
        guard values.allSatisfy({ $0.isFinite }) else { return nil }
        return TryOnAffine(a: a, b: b, c: c, d: d, e: e, f: f)
    }

    // MARK: - Anchors and adjustments

    static func validateAnchors(category: GarmentCategory, anchors: TryOnAnchorMap) -> AnchorValidationResult {
        var missing: [String] = []
        var invalid: [String] = []
        for name in requiredAnchors(for: category) {
            guard let point = anchors[name] else {
                missing.append(name)
                continue
            }
            if !isValid(point) { invalid.append(name) }
        }
        return AnchorValidationResult(ok: missing.isEmpty && invalid.isEmpty, missing: missing, invalid: invalid)
    }

    static func clampAdjustment(_ adjustment: TryOnAdjustment, limits: AdjustmentLimits = .standard) -> TryOnAdjustment {
        func clamp(_ value: Double, _ lo: Double, _ hi: Double) -> Double {
            guard value.isFinite else { return 0 }
            return min(hi, max(lo, value))
        }

        func neutralised(_ value: Double, neutral: Double) -> Double {
            value.isFinite ? value : neutral
        }

        return TryOnAdjustment(
            offsetX: clamp(neutralised(adjustment.offsetX, neutral: 0), -limits.offset, limits.offset),
            offsetY: clamp(neutralised(adjustment.offsetY, neutral: 0), -limits.offset, limits.offset),
            scale: clamp(neutralised(adjustment.scale, neutral: 1), limits.minScale, limits.maxScale),
            rotation: clamp(neutralised(adjustment.rotation, neutral: 0), -limits.maxRotationDeg, limits.maxRotationDeg),
            shoulderScale: clamp(neutralised(adjustment.shoulderScale, neutral: 1), limits.minStretch, limits.maxStretch),
            waistScale: clamp(neutralised(adjustment.waistScale, neutral: 1), limits.minStretch, limits.maxStretch),
            lengthScale: clamp(neutralised(adjustment.lengthScale, neutral: 1), limits.minStretch, limits.maxStretch)
        )
    }

    static func isValidAdjustment(_ adjustment: TryOnAdjustment, limits: AdjustmentLimits = .standard) -> Bool {
        let values = [adjustment.offsetX, adjustment.offsetY, adjustment.scale, adjustment.rotation,
                      adjustment.shoulderScale, adjustment.waistScale, adjustment.lengthScale]
        guard values.allSatisfy({ $0.isFinite }) else { return false }
        return abs(adjustment.offsetX) <= limits.offset
            && abs(adjustment.offsetY) <= limits.offset
            && adjustment.scale >= limits.minScale && adjustment.scale <= limits.maxScale
            && abs(adjustment.rotation) <= limits.maxRotationDeg
            && adjustment.shoulderScale >= limits.minStretch && adjustment.shoulderScale <= limits.maxStretch
            && adjustment.waistScale >= limits.minStretch && adjustment.waistScale <= limits.maxStretch
            && adjustment.lengthScale >= limits.minStretch && adjustment.lengthScale <= limits.maxStretch
    }

    // MARK: - Mesh

    static func validate(mesh: TryOnMesh) -> TryOnMeshValidation {
        guard mesh.vertices.count >= 3, !mesh.indices.isEmpty else {
            return .invalid(.empty)
        }
        guard mesh.indices.count % 3 == 0 else {
            return .invalid(.badIndexCount)
        }
        for vertex in mesh.vertices {
            if !isValid(vertex.position) || !vertex.uv.x.isFinite || !vertex.uv.y.isFinite {
                return .invalid(.invalidVertex)
            }
        }
        var winding: Double?
        var index = 0
        while index < mesh.indices.count {
            let ia = mesh.indices[index]
            let ib = mesh.indices[index + 1]
            let ic = mesh.indices[index + 2]
            let triangleIndex = index / 3
            guard ia >= 0, ib >= 0, ic >= 0,
                  ia < mesh.vertices.count, ib < mesh.vertices.count, ic < mesh.vertices.count else {
                return .invalid(.outOfRangeIndex, triangle: triangleIndex)
            }
            let tri = TryOnTriangle(
                a: mesh.vertices[ia].position,
                b: mesh.vertices[ib].position,
                c: mesh.vertices[ic].position
            )
            if isDegenerate(tri) {
                return .invalid(.degenerateTriangle, triangle: triangleIndex)
            }
            let sign = signedArea(tri) > 0 ? 1.0 : -1.0
            if let existing = winding {
                if existing != sign {
                    return .invalid(.inconsistentWinding, triangle: triangleIndex)
                }
            } else {
                winding = sign
            }
            index += 3
        }
        return .valid
    }

    static func buildGridMesh(columns: Int, rows: Int, quad: [TryOnPoint], uvRect: TryOnUVRect = .full) throws -> TryOnMesh {
        guard columns >= 2, rows >= 2, quad.count == 4 else {
            throw TryOnGeometryError.invalidGrid
        }
        let (tl, tr, br, bl) = (quad[0], quad[1], quad[2], quad[3])
        var vertices: [TryOnMeshVertex] = []
        for row in 0..<rows {
            let v = Double(row) / Double(rows - 1)
            for col in 0..<columns {
                let u = Double(col) / Double(columns - 1)
                vertices.append(
                    TryOnMeshVertex(
                        position: bilinear(tl: tl, tr: tr, br: br, bl: bl, u: u, v: v),
                        uv: TryOnUV(x: uvRect.x + u * uvRect.width, y: uvRect.y + v * uvRect.height)
                    )
                )
            }
        }
        var indices: [Int] = []
        for row in 0..<(rows - 1) {
            for col in 0..<(columns - 1) {
                let tlIndex = row * columns + col
                let trIndex = tlIndex + 1
                let blIndex = tlIndex + columns
                let brIndex = blIndex + 1
                indices.append(contentsOf: [tlIndex, trIndex, brIndex])
                indices.append(contentsOf: [tlIndex, brIndex, blIndex])
            }
        }
        return TryOnMesh(vertices: vertices, indices: indices)
    }

    static func buildStripMesh(rows: [[TryOnPoint]], uvRect: TryOnUVRect = .full) throws -> TryOnMesh {
        guard rows.count >= 2, let first = rows.first, first.count >= 2 else {
            throw TryOnGeometryError.invalidStrip
        }
        let columns = first.count
        guard rows.allSatisfy({ $0.count == columns }) else {
            throw TryOnGeometryError.invalidStrip
        }
        var vertices: [TryOnMeshVertex] = []
        for row in 0..<rows.count {
            let v = Double(row) / Double(rows.count - 1)
            for col in 0..<columns {
                let u = Double(col) / Double(columns - 1)
                vertices.append(
                    TryOnMeshVertex(
                        position: rows[row][col],
                        uv: TryOnUV(x: uvRect.x + u * uvRect.width, y: uvRect.y + v * uvRect.height)
                    )
                )
            }
        }
        var indices: [Int] = []
        for row in 0..<(rows.count - 1) {
            for col in 0..<(columns - 1) {
                let tlIndex = row * columns + col
                let trIndex = tlIndex + 1
                let blIndex = tlIndex + columns
                let brIndex = blIndex + 1
                indices.append(contentsOf: [tlIndex, trIndex, brIndex])
                indices.append(contentsOf: [tlIndex, brIndex, blIndex])
            }
        }
        return TryOnMesh(vertices: vertices, indices: indices)
    }

    static func buildTeeMesh(anchors: TryOnAnchorMap) throws -> TeeMeshParts {
        func anchor(_ name: String) throws -> TryOnPoint {
            guard let point = anchors[name], isValid(point) else {
                throw TryOnGeometryError.missingAnchor(name)
            }
            return point
        }
        let collar = try anchor("collarCenter")
        let lShoulder = try anchor("leftShoulder")
        let rShoulder = try anchor("rightShoulder")
        let lSleeve = try anchor("leftSleeveEnd")
        let rSleeve = try anchor("rightSleeveEnd")
        let lUnder = try anchor("leftUnderarm")
        let rUnder = try anchor("rightUnderarm")
        let lHem = try anchor("leftHem")
        let rHem = try anchor("rightHem")

        let torso = try buildGridMesh(
            columns: 3,
            rows: 4,
            quad: [lShoulder, rShoulder, rHem, lHem],
            uvRect: TryOnUVRect(x: 0.2, y: 0, width: 0.6, height: 1)
        )
        let leftSleeve = try buildGridMesh(
            columns: 2,
            rows: 2,
            quad: [lShoulder, collar, lUnder, lSleeve],
            uvRect: TryOnUVRect(x: 0, y: 0, width: 0.2, height: 0.5)
        )
        let rightSleeve = try buildGridMesh(
            columns: 2,
            rows: 2,
            quad: [collar, rShoulder, rSleeve, rUnder],
            uvRect: TryOnUVRect(x: 0.8, y: 0, width: 0.2, height: 0.5)
        )
        return TeeMeshParts(torso: torso, leftSleeve: leftSleeve, rightSleeve: rightSleeve)
    }

    static func buildTrousersMesh(anchors: TryOnAnchorMap) throws -> TrousersMeshParts {
        func anchor(_ name: String) throws -> TryOnPoint {
            guard let point = anchors[name], isValid(point) else {
                throw TryOnGeometryError.missingAnchor(name)
            }
            return point
        }
        let waistL = try anchor("waistLeft")
        let waistR = try anchor("waistRight")
        let crotch = try anchor("crotch")
        let lKneeOuter = try anchor("leftKneeOuter")
        let lKneeInner = try anchor("leftKneeInner")
        let rKneeInner = try anchor("rightKneeInner")
        let rKneeOuter = try anchor("rightKneeOuter")
        let lHemOuter = try anchor("leftHemOuter")
        let lHemInner = try anchor("leftHemInner")
        let rHemInner = try anchor("rightHemInner")
        let rHemOuter = try anchor("rightHemOuter")

        let leftLeg = try buildStripMesh(
            rows: [
                [waistL, crotch],
                [lKneeOuter, lKneeInner],
                [lHemOuter, lHemInner]
            ],
            uvRect: TryOnUVRect(x: 0, y: 0.25, width: 0.5, height: 0.75)
        )
        let rightLeg = try buildStripMesh(
            rows: [
                [crotch, waistR],
                [rKneeInner, rKneeOuter],
                [rHemInner, rHemOuter]
            ],
            uvRect: TryOnUVRect(x: 0.5, y: 0.25, width: 0.5, height: 0.75)
        )
        return TrousersMeshParts(leftLeg: leftLeg, rightLeg: rightLeg)
    }

    // MARK: - Checksum (must match the TypeScript FNV-1a implementation)

    static func meshChecksum(_ mesh: TryOnMesh) -> String {
        var hash: UInt32 = 2_166_136_261

        func mix(_ value: Double) {
            let rounded = floor(value * 1_000_000 + 0.5)
            let quantised = Int32(truncatingIfNeeded: Int64(rounded))
            let unsigned = UInt32(bitPattern: quantised)
            for shift in stride(from: 0, through: 24, by: 8) {
                hash ^= (unsigned >> UInt32(shift)) & 0xff
                hash = UInt32(truncatingIfNeeded: UInt64(hash) * 16_777_619)
            }
        }

        for vertex in mesh.vertices {
            mix(vertex.position.x)
            mix(vertex.position.y)
            mix(vertex.uv.x)
            mix(vertex.uv.y)
        }
        for index in mesh.indices {
            mix(Double(index))
        }
        return String(format: "%08x", hash)
    }
}
