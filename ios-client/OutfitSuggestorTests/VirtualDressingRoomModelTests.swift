import XCTest
import UIKit
@testable import OutfitSuggestor

private struct StubCapabilityFetcher: CapabilityFetching {
    let result: Result<CapabilityResponse, Error>

    func fetchCapabilities() async throws -> CapabilityResponse {
        try result.get()
    }
}

@MainActor
final class VirtualDressingRoomModelTests: XCTestCase {
    private func makeFlagService(enabled: Bool) -> FeatureFlagService {
        FeatureFlagService(
            fetcher: StubCapabilityFetcher(
                result: .success(
                    CapabilityResponse(features: CapabilityFlags(virtualTryOnEnabled: enabled))
                )
            )
        )
    }

    func testGateIsDisabledWhenServerFlagIsOff() async {
        let model = VirtualDressingRoomModel(
            isAuthenticated: true,
            accountID: 7,
            flagService: makeFlagService(enabled: false)
        )
        await model.load()
        XCTAssertEqual(model.gate, .disabled)
    }

    func testGateRequiresSignInWhenFlagIsOn() async {
        let model = VirtualDressingRoomModel(
            isAuthenticated: false,
            accountID: nil,
            flagService: makeFlagService(enabled: true)
        )
        await model.load()
        XCTAssertEqual(model.gate, .signIn)
    }

    func testGateIsReadyForAuthenticatedAccount() async {
        let model = VirtualDressingRoomModel(
            isAuthenticated: true,
            accountID: 9,
            flagService: makeFlagService(enabled: true)
        )
        await model.load()
        XCTAssertEqual(model.gate, .ready)
    }

    func testDeepLinkParsingAcceptsOnlyNumericIDs() {
        let url = URL(string: "tryon://open?shirt=12&trouser=nope")
        let ids = VirtualDressingRoomModel.itemIDs(from: url)
        XCTAssertEqual(ids.shirt, 12)
        XCTAssertNil(ids.trouser)
        XCTAssertEqual(VirtualDressingRoomModel.itemIDs(from: nil).shirt, nil)
    }

    func testAttachPhotoKeepsImageInMemoryAndExplainsMissingPoseModel() {
        let model = VirtualDressingRoomModel(
            isAuthenticated: true,
            accountID: 7,
            flagService: makeFlagService(enabled: true)
        )
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 2, height: 2))
        let data = renderer.pngData { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 2, height: 2))
        }
        model.attachPhoto(data: data)
        XCTAssertNotNil(model.photo)
        XCTAssertTrue(model.message?.contains("not bundled") == true)
    }

    func testAttachInvalidPhotoIsRejected() {
        let model = VirtualDressingRoomModel(
            isAuthenticated: true,
            accountID: 7,
            flagService: makeFlagService(enabled: true)
        )
        model.attachPhoto(data: Data([0, 1, 2]))
        XCTAssertNil(model.photo)
        XCTAssertTrue(model.message?.contains("could not be opened") == true)
    }

    func testDeleteOnDeviceDataRequiresAccount() {
        let model = VirtualDressingRoomModel(
            isAuthenticated: false,
            accountID: nil,
            flagService: makeFlagService(enabled: true)
        )
        model.deleteOnDeviceData()
        XCTAssertFalse(model.didDeleteData)
    }
}
