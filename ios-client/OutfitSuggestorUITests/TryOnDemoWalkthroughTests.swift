//
//  TryOnDemoWalkthroughTests.swift
//  OutfitSuggestorUITests
//
//  Opt-in end-to-end walkthrough of the flag-gated Virtual Dressing Room against
//  a real, populated account. Skipped unless `TRYON_DEMO_TOKEN` is provided, so
//  CI never depends on a seeded database.
//
//  Usage:
//    TEST_RUNNER_TRYON_DEMO_TOKEN=<jwt> xcodebuild test \
//      -project OutfitSuggestor.xcodeproj -scheme OutfitSuggestor \
//      -destination 'platform=iOS Simulator,name=iPhone 17' \
//      -only-testing:OutfitSuggestorUITests/TryOnDemoWalkthroughTests
//
//  The token is passed as a UserDefaults argument (`-outfit_suggestor_auth_token`),
//  which is exactly how `TokenStorage` reads it: no password is needed and nothing
//  is written to disk.
//

import XCTest

final class TryOnDemoWalkthroughTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        executionTimeAllowance = 300
    }

    private func attach(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// Scroll the form until `element` is visibly hittable, then tap its centre.
    /// Coordinate taps avoid XCTest's scroll-to-visible, which SIGKILL'd the
    /// runner on iOS 26 (same reason as `OutfitAppE2ETests.safeTap`).
    @discardableResult
    private func tapVisible(_ element: XCUIElement, attempts: Int = 8, file: StaticString = #filePath, line: UInt = #line) -> Bool {
        let window = app.windows.firstMatch.frame
        for _ in 0..<attempts {
            if element.exists, element.isHittable, element.frame.maxY < window.maxY - 40, element.frame.minY > window.minY + 40 {
                // Already on screen: a plain tap needs no scroll-to-visible.
                element.tap()
                return true
            }
            let scroll = app.scrollViews.firstMatch
            guard scroll.exists else { break }
            scroll.swipeUp()
        }
        XCTFail("Element never became hittable: \(element)", file: file, line: line)
        return false
    }

    func testDemoWardrobeTryOnWalkthrough() throws {
        let token = ProcessInfo.processInfo.environment["TRYON_DEMO_TOKEN"] ?? ""
        try XCTSkipIf(token.isEmpty, "Set TRYON_DEMO_TOKEN to a demo-account JWT to run this walkthrough")

        app = XCUIApplication()
        app.launchArguments += ["-outfit_suggestor_auth_token", token]
        app.launch()

        XCTAssertTrue(
            app.buttons["main.getSuggestionButton"].waitForExistence(timeout: 60),
            "Suggest screen did not become ready (is the backend running with the flag on?)"
        )
        attach("01-signed-in-suggest")

        // "Random from Wardrobe" is a two-step affordance on iOS: the control opens a
        // confirmation dialog ("Choose how you want to discover your next look") and the
        // dialog's own option performs the request. Tap the sheet option, not the control.
        let disclosureButton = app.buttons["Random from Wardrobe"]
        if disclosureButton.waitForExistence(timeout: 6) {
            tapVisible(disclosureButton)
        } else {
            tapVisible(app.buttons["Random picks"])
            XCTAssertTrue(
                app.buttons["Random from Wardrobe"].waitForExistence(timeout: 10),
                "Random picks did not expand"
            )
            tapVisible(app.buttons["Random from Wardrobe"])
        }

        let sheet = app.sheets.firstMatch
        if sheet.waitForExistence(timeout: 5) {
            let option = sheet.buttons["Random from Wardrobe"]
            XCTAssertTrue(option.waitForExistence(timeout: 5), "Dialog has no Random from Wardrobe option")
            option.tap()
        }
        attach("03-random-requested")

        let resultCard = app.descendants(matching: .any)["main.resultCard"]
        let resultTitle = app.staticTexts["main.resultTitle"]
        let deadline = Date().addingTimeInterval(240)
        while Date() < deadline && !(resultTitle.exists || resultCard.exists) {
            RunLoop.current.run(until: Date().addingTimeInterval(1))
        }
        XCTAssertTrue(
            resultTitle.exists || resultCard.exists,
            "Random outfit never arrived"
        )
        attach("04-result-with-entry")

        // The card's `.accessibilityIdentifier("main.resultCard")` overrides descendants,
        // so the entry button is only addressable by its label.
        let entry = app.buttons["Try on"].firstMatch
        let entryVisible = entry.waitForExistence(timeout: 30)
        attach(entryVisible ? "05-tryon-entry-present" : "05-tryon-entry-missing")
        XCTAssertTrue(entryVisible, "Try on entry did not appear on the result card")
        tapVisible(entry, attempts: 10)

        let picker = app.buttons["tryOn.photoPicker"]
        let unsupported = app.staticTexts["tryOn.unsupported"]
        let gateDeadline = Date().addingTimeInterval(40)
        while Date() < gateDeadline && !(picker.exists || unsupported.exists) {
            RunLoop.current.run(until: Date().addingTimeInterval(1))
        }
        attach("06-dressing-room")
        XCTAssertTrue(picker.exists || unsupported.exists, "Dressing room never opened")

        let delete = app.buttons["tryOn.delete"]
        if delete.waitForExistence(timeout: 10) {
            tapVisible(delete, attempts: 6)
            XCTAssertTrue(
                app.staticTexts["On-device try-on data was deleted."].waitForExistence(timeout: 10),
                "Delete did not confirm"
            )
            RunLoop.current.run(until: Date().addingTimeInterval(1.5))
            attach("07-on-device-data-deleted")
        }
    }
}
