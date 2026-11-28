import XCTest
@testable import OutfitSuggestor

/// Phase C — deterministic geometry parity with the web implementation.
/// Expectations come from the canonical shared vector file.
final class TryOnGeometryTests: XCTestCase {
    // MARK: - Vector loading

    private struct Vectors {
        let json: [String: Any]
    }

    private func loadVectors() throws -> Vectors {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .appendingPathComponent("../../docs/virtual-try-on/test-vectors/v1/geometry.json")
            .standardizedFileURL
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: url.path),
            "Shared vector file missing at \(url.path)"
        )
        let data = try Data(contentsOf: url)
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw NSError(domain: "Vectors", code: 1)
        }
        return Vectors(json: json)
    }

    private func point(_ value: Any?) -> TryOnPoint {
        let dict = value as? [String: Any] ?? [:]
        return TryOnPoint(
            x: (dict["x"] as? NSNumber)?.doubleValue ?? .nan,
            y: (dict["y"] as? NSNumber)?.doubleValue ?? .nan
        )
    }

    private func dictionary(_ value: Any?) -> [String: Any] {
        value as? [String: Any] ?? [:]
    }

    private func list(_ value: Any?) -> [[String: Any]] {
        value as? [[String: Any]] ?? []
    }

    private func anchors(_ value: Any?) -> TryOnAnchorMap {
        dictionary(value).reduce(into: TryOnAnchorMap()) { result, entry in
            result[entry.key] = point(entry.value)
        }
    }

    // MARK: - Coordinate conversion

    func testNormalizePointsMatchVectors() throws {
        let vectors = try loadVectors()
        for vector in list(vectors.json["normalizePoints"]) {
            let result = try TryOnGeometry.normalize(
                pixel: point(vector["point"]),
                width: (vector["width"] as? NSNumber)?.doubleValue ?? 0,
                height: (vector["height"] as? NSNumber)?.doubleValue ?? 0
            )
            let expected = point(vector["expected"])
            XCTAssertEqual(result.x, expected.x, accuracy: 1e-9)
            XCTAssertEqual(result.y, expected.y, accuracy: 1e-9)
        }
    }

    func testVisionConversionMatchesVectors() throws {
        let vectors = try loadVectors()
        for vector in list(vectors.json["visionConversions"]) {
            let result = try TryOnGeometry.visionToTopLeft(point(vector["input"]))
            let expected = point(vector["expected"])
            XCTAssertEqual(result.x, expected.x, accuracy: 1e-9)
            XCTAssertEqual(result.y, expected.y, accuracy: 1e-9)
        }
    }

    func testExifNormalizationMatchesVectors() throws {
        let vectors = try loadVectors()
        for vector in list(vectors.json["exif"]) {
            let orientation = (vector["orientation"] as? NSNumber)?.intValue ?? 1
            let result = try TryOnGeometry.normalizeExif(point(vector["input"]), orientation: orientation)
            let expected = point(vector["expected"])
            XCTAssertEqual(result.x, expected.x, accuracy: 1e-9)
            XCTAssertEqual(result.y, expected.y, accuracy: 1e-9)
        }
    }

    // MARK: - Point validation

    func testRejectsNaNAndBadConfidence() {
        XCTAssertFalse(TryOnGeometry.isValid(TryOnPoint(x: .nan, y: 0)))
        XCTAssertFalse(TryOnGeometry.isValid(TryOnPoint(x: 0, y: .infinity)))
        XCTAssertFalse(TryOnGeometry.isValid(TryOnPoint(x: 0.5, y: 0.5, confidence: 1.2)))
        XCTAssertFalse(TryOnGeometry.isValid(TryOnPoint(x: 0.5, y: 0.5, confidence: -0.1)))
        XCTAssertTrue(TryOnGeometry.isValid(TryOnPoint(x: 0.5, y: 0.5, confidence: 0.7)))
        XCTAssertTrue(TryOnGeometry.isValid(TryOnPoint(x: 0.5, y: 0.5)))
    }

    // MARK: - Triangles and affine

    func testTriangleVectors() throws {
        let vectors = try loadVectors()
        for vector in list(vectors.json["triangles"]) {
            let points = list(vector["points"]).map { point($0) }
            let triangle = TryOnTriangle(a: points[0], b: points[1], c: points[2])
            let expectedArea = (vector["signedArea"] as? NSNumber)?.doubleValue ?? 0
            XCTAssertEqual(TryOnGeometry.signedArea(triangle), expectedArea, accuracy: 1e-9)
            let expectedDegenerate = (vector["degenerate"] as? Bool) ?? false
            XCTAssertEqual(
                abs(TryOnGeometry.signedArea(triangle)) < 1e-6,
                expectedDegenerate
            )
        }
    }

    func testAffineVectors() throws {
        let vectors = try loadVectors()
        for vector in list(vectors.json["affine"]) {
            let srcPoints = list(vector["src"]).map { point($0) }
            let dstPoints = list(vector["dst"]).map { point($0) }
            let src = TryOnTriangle(a: srcPoints[0], b: srcPoints[1], c: srcPoints[2])
            let dst = TryOnTriangle(a: dstPoints[0], b: dstPoints[1], c: dstPoints[2])
            let affine = TryOnGeometry.affine(from: src, to: dst)

            if (vector["degenerate"] as? Bool) == true {
                XCTAssertNil(affine)
                continue
            }
            let unwrapped = try XCTUnwrap(affine)
            for probe in list(vector["probes"]) {
                let result = unwrapped.apply(point(probe["input"]))
                let expected = point(probe["expected"])
                XCTAssertEqual(result.x, expected.x, accuracy: 1e-9)
                XCTAssertEqual(result.y, expected.y, accuracy: 1e-9)
            }
        }
    }

    // MARK: - Adjustments

    func testAdjustmentVectors() throws {
        let vectors = try loadVectors()
        for vector in list(vectors.json["adjustment"]) {
            let input = dictionary(vector["input"])
            let nanFields = vector["nanFields"] as? [String] ?? []
            func value(_ key: String) -> Double {
                if nanFields.contains(key) { return .nan }
                return (input[key] as? NSNumber)?.doubleValue ?? .nan
            }
            let adjustment = TryOnAdjustment(
                offsetX: value("offsetX"),
                offsetY: value("offsetY"),
                scale: value("scale"),
                rotation: value("rotation"),
                shoulderScale: value("shoulderScale"),
                waistScale: value("waistScale"),
                lengthScale: value("lengthScale")
            )
            let result = TryOnGeometry.clampAdjustment(adjustment)
            let expected = dictionary(vector["expected"])
            XCTAssertEqual(result.offsetX, (expected["offsetX"] as? NSNumber)?.doubleValue ?? 0, accuracy: 1e-9)
            XCTAssertEqual(result.offsetY, (expected["offsetY"] as? NSNumber)?.doubleValue ?? 0, accuracy: 1e-9)
            XCTAssertEqual(result.scale, (expected["scale"] as? NSNumber)?.doubleValue ?? 0, accuracy: 1e-9)
            XCTAssertEqual(result.rotation, (expected["rotation"] as? NSNumber)?.doubleValue ?? 0, accuracy: 1e-9)
            XCTAssertEqual(result.shoulderScale, (expected["shoulderScale"] as? NSNumber)?.doubleValue ?? 0, accuracy: 1e-9)
            XCTAssertEqual(result.waistScale, (expected["waistScale"] as? NSNumber)?.doubleValue ?? 0, accuracy: 1e-9)
            XCTAssertEqual(result.lengthScale, (expected["lengthScale"] as? NSNumber)?.doubleValue ?? 0, accuracy: 1e-9)
            XCTAssertTrue(TryOnGeometry.isValidAdjustment(result))
        }
    }

    // MARK: - Mesh parity

    func testTeeMeshMatchesCountsAndChecksums() throws {
        let vectors = try loadVectors()
        let fixtures = dictionary(vectors.json["meshFixtures"])
        let expected = dictionary(fixtures["expect"])
        let counts = dictionary(expected["teeVertexCounts"])
        let checksums = dictionary(expected["checksums"])

        let parts = try TryOnGeometry.buildTeeMesh(anchors: anchors(fixtures["teeAnchors"]))

        XCTAssertEqual(parts.torso.vertices.count, counts["torso"] as? Int ?? -1)
        XCTAssertEqual(parts.leftSleeve.vertices.count, counts["leftSleeve"] as? Int ?? -1)
        XCTAssertEqual(parts.rightSleeve.vertices.count, counts["rightSleeve"] as? Int ?? -1)
        XCTAssertEqual(TryOnGeometry.validate(mesh: parts.torso).ok, true)

        XCTAssertEqual(TryOnGeometry.meshChecksum(parts.torso), checksums["torso"] as? String)
        XCTAssertEqual(TryOnGeometry.meshChecksum(parts.leftSleeve), checksums["leftSleeve"] as? String)
        XCTAssertEqual(TryOnGeometry.meshChecksum(parts.rightSleeve), checksums["rightSleeve"] as? String)
    }

    func testTrousersMeshMatchesCountsAndChecksums() throws {
        let vectors = try loadVectors()
        let fixtures = dictionary(vectors.json["meshFixtures"])
        let expected = dictionary(fixtures["expect"])
        let checksums = dictionary(expected["checksums"])

        let parts = try TryOnGeometry.buildTrousersMesh(anchors: anchors(fixtures["trousersAnchors"]))

        XCTAssertEqual(parts.leftLeg.vertices.count, 6)
        XCTAssertEqual(parts.leftLeg.triangleCount, 4)
        XCTAssertEqual(TryOnGeometry.validate(mesh: parts.leftLeg).ok, true)
        XCTAssertEqual(TryOnGeometry.validate(mesh: parts.rightLeg).ok, true)

        XCTAssertEqual(TryOnGeometry.meshChecksum(parts.leftLeg), checksums["leftLeg"] as? String)
        XCTAssertEqual(TryOnGeometry.meshChecksum(parts.rightLeg), checksums["rightLeg"] as? String)

        // Middle row must equal the knee anchors exactly.
        let trousers = anchors(fixtures["trousersAnchors"])
        let leftKneeOuter = try XCTUnwrap(trousers["leftKneeOuter"])
        let leftKneeInner = try XCTUnwrap(trousers["leftKneeInner"])
        XCTAssertEqual(parts.leftLeg.vertices[2].position, leftKneeOuter)
        XCTAssertEqual(parts.leftLeg.vertices[3].position, leftKneeInner)
    }

    func testRejectsInconsistentWinding() {
        let mesh = TryOnMesh(
            vertices: [
                TryOnMeshVertex(position: TryOnPoint(x: 0, y: 0), uv: TryOnUV(x: 0, y: 0)),
                TryOnMeshVertex(position: TryOnPoint(x: 1, y: 0), uv: TryOnUV(x: 1, y: 0)),
                TryOnMeshVertex(position: TryOnPoint(x: 0, y: 1), uv: TryOnUV(x: 0, y: 1)),
                TryOnMeshVertex(position: TryOnPoint(x: 1, y: 1), uv: TryOnUV(x: 1, y: 1))
            ],
            indices: [0, 1, 3, 0, 2, 3]
        )
        let validation = TryOnGeometry.validate(mesh: mesh)
        XCTAssertFalse(validation.ok)
        XCTAssertEqual(validation.reason, .inconsistentWinding)
    }

    func testMissingAnchorThrows() {
        XCTAssertThrowsError(try TryOnGeometry.buildTeeMesh(anchors: [:])) { error in
            guard let geoError = error as? TryOnGeometryError,
                  case .missingAnchor = geoError else {
                return XCTFail("Expected missingAnchor, got \(error)")
            }
        }
    }

    func testValidateAnchorsReportsNames() {
        let result = TryOnGeometry.validateAnchors(
            category: .tee,
            anchors: [
                "collarCenter": TryOnPoint(x: 0.5, y: 0.2),
                "leftShoulder": TryOnPoint(x: 0.4, y: 0.2)
            ]
        )
        XCTAssertFalse(result.ok)
        XCTAssertTrue(result.missing.contains("rightShoulder"))
        XCTAssertTrue(result.missing.contains("leftHem"))
    }
}
