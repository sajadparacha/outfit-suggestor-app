import XCTest
@testable import OutfitSuggestor

/// Phase E/F — mask math, heuristic matting and the compositing plan.
/// Synthetic masks only; no model assets or photo corpus required.
final class TryOnMaskTests: XCTestCase {
    // MARK: - Helpers

    private func mask(_ width: Int, _ height: Int, _ values: [UInt8]) throws -> TryOnAlphaMask {
        TryOnAlphaMask(width: width, height: height, data: values)
    }

    private func rgba(_ width: Int, _ height: Int, _ paint: (Int, Int) -> (UInt8, UInt8, UInt8)) -> [UInt8] {
        var data = [UInt8](repeating: 0, count: width * height * 4)
        for y in 0..<height {
            for x in 0..<width {
                let (r, g, b) = paint(x, y)
                let index = (y * width + x) * 4
                data[index] = r
                data[index + 1] = g
                data[index + 2] = b
                data[index + 3] = 255
            }
        }
        return data
    }

    // MARK: - Basics

    func testCreateRejectsInvalidDimensions() {
        XCTAssertThrowsError(try TryOnMask.create(width: 0, height: 4)) { error in
            XCTAssertEqual(error as? TryOnMaskError, .invalidDimensions)
        }
    }

    func testAlphaAtClampsOutsideBounds() throws {
        let m = try mask(2, 2, [10, 20, 30, 40])
        XCTAssertEqual(m.alphaAt(x: 0, y: 0), 10)
        XCTAssertEqual(m.alphaAt(x: 1, y: 1), 40)
        XCTAssertEqual(m.alphaAt(x: -1, y: 0), 0)
        XCTAssertEqual(m.alphaAt(x: 2, y: 0), 0)
    }

    func testCoverageMeanAndThreshold() throws {
        let m = try mask(2, 2, [0, 255, 0, 255])
        XCTAssertEqual(try TryOnMask.coverage(m), 0.5, accuracy: 1e-9)
        XCTAssertEqual(try TryOnMask.coverage(m, threshold: 128), 0.5, accuracy: 1e-9)
    }

    func testBoundingBoxAndCrop() throws {
        let m = try mask(4, 4, [
            0, 0, 0, 0,
            0, 255, 255, 0,
            0, 255, 255, 0,
            0, 0, 0, 0,
        ])
        let box = try XCTUnwrap(try TryOnMask.boundingBox(m))
        XCTAssertEqual(box, TryOnMaskRect(x: 1, y: 1, width: 2, height: 2))
        let cropped = try TryOnMask.crop(m, rect: box)
        XCTAssertEqual(cropped.width, 2)
        XCTAssertEqual(cropped.height, 2)
        XCTAssertEqual(cropped.data, [255, 255, 255, 255])
    }

    func testFeatherRadiusZeroIsIdentity() throws {
        let m = try mask(2, 1, [0, 255])
        XCTAssertEqual(try TryOnMask.feather(m, radius: 0).data, m.data)
    }

    func testKeepConnectedComponentDropsDetachedSpeck() throws {
        let m = try mask(3, 1, [255, 0, 255])
        let kept = try TryOnMask.keepConnectedComponent(m, threshold: 128)
        XCTAssertEqual(kept.data, [255, 0, 0])
        XCTAssertEqual(try TryOnMask.countComponents(m), 2)
    }

    func testUncoveredFractionAndSizeMismatch() throws {
        let inner = try mask(1, 2, [255, 255])
        let outer = try mask(1, 2, [255, 0])
        XCTAssertEqual(try TryOnMask.uncoveredFraction(inner: inner, outer: outer), 0.5, accuracy: 1e-9)
        XCTAssertThrowsError(try TryOnMask.uncoveredFraction(inner: inner, outer: try mask(2, 1, [0, 0]))) { error in
            XCTAssertEqual(error as? TryOnMaskError, .sizeMismatch)
        }
    }

    func testQualityHeuristics() throws {
        XCTAssertEqual(try TryOnMask.assessQuality(try mask(1, 1, [0])).reason, .empty)
        XCTAssertEqual(
            try TryOnMask.assessQuality(try mask(100, 100, [UInt8](repeating: 0, count: 10_000))).reason,
            .empty
        )

        var tiny = [UInt8](repeating: 0, count: 100 * 100)
        tiny[0] = 255
        XCTAssertEqual(try TryOnMask.assessQuality(try mask(100, 100, tiny)).reason, .tiny)

        let full = try mask(4, 4, [UInt8](repeating: 255, count: 16))
        XCTAssertEqual(try TryOnMask.assessQuality(full).reason, .fullBackground)

        let split = try mask(3, 1, [255, 0, 255])
        XCTAssertEqual(try TryOnMask.assessQuality(split).reason, .notSingleComponent)
        XCTAssertTrue(try TryOnMask.assessQuality(split, allowDisconnected: true).ok)
    }

    func testUnionTakesMaximumAlpha() throws {
        let a = try mask(2, 1, [200, 0])
        let b = try mask(2, 1, [0, 50])
        XCTAssertEqual(try TryOnMask.union([a, b]).data, [200, 50])
    }

    // MARK: - chromaMatte

    func testChromaMatteRemovesBorderConnectedBackground() throws {
        let pixels = rgba(7, 7) { x, y in
            let inSquare = x >= 2 && x <= 4 && y >= 2 && y <= 4
            return inSquare ? (0, 0, 0) : (255, 255, 255)
        }
        let m = try TryOnMask.chromaMatte(rgba: pixels, width: 7, height: 7, tolerance: 20, featherRadius: 1)
        XCTAssertEqual(m.alphaAt(x: 0, y: 0), 0)
        XCTAssertEqual(m.alphaAt(x: 3, y: 3), 255)
        let coverage = try TryOnMask.coverage(m)
        XCTAssertGreaterThan(coverage, 0.1)
        XCTAssertLessThan(coverage, 0.35)
    }

    func testChromaMatteKeepsEnclosedBackgroundColour() throws {
        let pixels = rgba(7, 7) { x, y in
            let inFrame = x >= 1 && x <= 5 && y >= 1 && y <= 5
            if inFrame && (x == 3 && y == 3) { return (255, 255, 255) }
            return (0, 0, 0)
        }
        let m = try TryOnMask.chromaMatte(rgba: pixels, width: 7, height: 7, tolerance: 20, featherRadius: 0)
        XCTAssertEqual(m.alphaAt(x: 3, y: 3), 255)
        XCTAssertEqual(m.alphaAt(x: 0, y: 0), 0)
    }

    func testChromaMatteSeedSelectsComponent() throws {
        let n = 9
        let pixels = rgba(n, n) { x, y in
            let first = x >= 2 && x <= 4 && y >= 2 && y <= 4
            let second = x >= 5 && x <= 7 && y >= 5 && y <= 7
            return first || second ? (0, 0, 0) : (255, 255, 255)
        }
        let both = try TryOnMask.chromaMatte(rgba: pixels, width: n, height: n, tolerance: 20, featherRadius: 0)
        XCTAssertEqual(try TryOnMask.countComponents(both), 2)

        let seeded = try TryOnMask.chromaMatte(
            rgba: pixels,
            width: n,
            height: n,
            tolerance: 20,
            featherRadius: 0,
            seed: (x: 3, y: 3)
        )
        XCTAssertEqual(try TryOnMask.countComponents(seeded), 1)
        XCTAssertEqual(seeded.alphaAt(x: 6, y: 6), 0)
    }

    func testChromaMatteRejectsMalformedBuffer() {
        XCTAssertThrowsError(try TryOnMask.chromaMatte(rgba: [0, 0, 0], width: 2, height: 2)) { error in
            XCTAssertEqual(error as? TryOnMaskError, .invalidPixelBuffer)
        }
    }

    // MARK: - Compositing plan

    func testLayerOrderIsLegsThenUpperThenProtection() {
        let ordered = TryOnCompositor.orderLayers([
            TryOnLayer(kind: .protected, garmentId: nil),
            TryOnLayer(kind: .upper, garmentId: 1),
            TryOnLayer(kind: .trousers, garmentId: 2),
        ])
        XCTAssertEqual(ordered.map(\.kind), [.trousers, .upper, .protected])
    }

    func testProtectedRegionsCoverHeadAndHands() {
        let landmarks: TryOnLandmarkMap = [
            "nose": TryOnPoint(x: 0.5, y: 0.2),
            "leftShoulder": TryOnPoint(x: 0.4, y: 0.35),
            "rightShoulder": TryOnPoint(x: 0.6, y: 0.35),
            "leftWrist": TryOnPoint(x: 0.3, y: 0.6),
            "rightWrist": TryOnPoint(x: 0.7, y: 0.6),
        ]
        let regions = TryOnCompositor.buildProtectedRegions(landmarks)
        XCTAssertEqual(regions.count, 3)
        XCTAssertTrue(TryOnCompositor.isProtected(TryOnPoint(x: 0.5, y: 0.2), regions: regions))
        XCTAssertTrue(TryOnCompositor.isProtected(TryOnPoint(x: 0.3, y: 0.6), regions: regions))
        XCTAssertFalse(TryOnCompositor.isProtected(TryOnPoint(x: 0.5, y: 0.9), regions: regions))
    }

    func testCoverageCompatibilityRejectsExcess() throws {
        let existing = try mask(4, 1, [255, 255, 255, 0])
        let garment = try mask(4, 1, [255, 0, 0, 0])
        let incompatible = try TryOnCompositor.assessCoverageCompatibility(
            existingClothing: existing,
            garmentUnion: garment
        )
        XCTAssertTrue(incompatible.evaluated)
        XCTAssertFalse(incompatible.compatible)
        XCTAssertThrowsError(try TryOnCompositor.assertCoverageCompatible(incompatible)) { error in
            XCTAssertEqual((error as? TryOnError)?.code, .coverageIncompatible)
        }

        let compatible = try TryOnCompositor.assessCoverageCompatibility(
            existingClothing: existing,
            garmentUnion: existing
        )
        XCTAssertTrue(compatible.compatible)
        XCTAssertNoThrow(try TryOnCompositor.assertCoverageCompatible(compatible))
    }

    func testCoverageWithoutSemanticMaskIsNotEvaluated() throws {
        let assessment = try TryOnCompositor.assessCoverageCompatibility(
            existingClothing: nil,
            garmentUnion: try mask(1, 1, [255])
        )
        XCTAssertFalse(assessment.evaluated)
        XCTAssertEqual(assessment.reason, "no_semantic_mask")
    }

    func testTorsocentrelineNeedsAllFourPoints() {
        let full: TryOnLandmarkMap = [
            "leftShoulder": TryOnPoint(x: 0.4, y: 0.2),
            "rightShoulder": TryOnPoint(x: 0.6, y: 0.2),
            "leftHip": TryOnPoint(x: 0.42, y: 0.55),
            "rightHip": TryOnPoint(x: 0.58, y: 0.55),
        ]
        let center = TryOnCompositor.torsoCenterline(full)
        XCTAssertEqual(center?.shoulderCenter, TryOnPoint(x: 0.5, y: 0.2))
        XCTAssertEqual(center?.hipCenter, TryOnPoint(x: 0.5, y: 0.55))

        var partial = full
        partial.removeValue(forKey: "rightHip")
        XCTAssertNil(TryOnCompositor.torsoCenterline(partial))
    }

    // MARK: - clusterMatte (parity with frontend/src/virtualTryOn/clusterMatte.test.ts)

    /// Two-tone backdrop with the garment touching an edge — the shape of the
    /// real wardrobe photos that defeat border-colour matting.
    private func twoTonePixels(size: Int) -> [UInt8] {
        var rgba = [UInt8](repeating: 0, count: size * size * 4)
        for y in 0..<size {
            for x in 0..<size {
                let index = (y * size + x) * 4
                let inSubject = x >= 8 && x <= size - 9 && y >= 6 && y <= size - 7
                let colour: (UInt8, UInt8, UInt8)
                if inSubject {
                    colour = (30, 60, 140)
                } else if y < size / 3 {
                    colour = (200, 190, 150)
                } else {
                    colour = (40, 42, 36)
                }
                rgba[index] = colour.0
                rgba[index + 1] = colour.1
                rgba[index + 2] = colour.2
                rgba[index + 3] = 255
            }
        }
        return rgba
    }

    func testClusterMatteSeparatesTwoToneBackdrop() throws {
        let size = 40
        let mask = try TryOnMask.clusterMatte(
            rgba: twoTonePixels(size: size),
            width: size,
            height: size,
            featherRadius: 0
        )
        let subject = try TryOnMask.coverage(mask, threshold: 128)
        XCTAssertGreaterThan(subject, 0.2)
        XCTAssertLessThan(subject, 0.75)
        XCTAssertEqual(mask.alphaAt(x: 20, y: 20), 255)
        XCTAssertEqual(mask.alphaAt(x: 2, y: 2), 0)
        XCTAssertEqual(mask.alphaAt(x: 2, y: size - 2), 0)
    }

    func testClusterMatteIsDeterministic() throws {
        let pixels = twoTonePixels(size: 24)
        let first = try TryOnMask.clusterMatte(rgba: pixels, width: 24, height: 24, featherRadius: 0)
        let second = try TryOnMask.clusterMatte(rgba: pixels, width: 24, height: 24, featherRadius: 0)
        XCTAssertEqual(first, second)
    }

    func testClusterMatteRejectsMalformedBuffer() {
        XCTAssertThrowsError(
            try TryOnMask.clusterMatte(rgba: [0, 0, 0], width: 2, height: 2)
        ) { error in
            XCTAssertEqual(error as? TryOnMaskError, .invalidPixelBuffer)
        }
    }

    func testKeepLargestComponentDropsSpecks() throws {
        var data = [UInt8](repeating: 0, count: 5)
        data[0] = 255
        data[1] = 255
        data[3] = 255
        let kept = try TryOnMask.keepLargestComponent(
            TryOnAlphaMask(width: 5, height: 1, data: data)
        )
        XCTAssertEqual(kept.data, [255, 255, 0, 0, 0])
    }
}
