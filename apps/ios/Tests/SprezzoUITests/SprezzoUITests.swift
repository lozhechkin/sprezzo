import XCTest

final class SprezzoUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    private func captureScreenshot(named name: String, app: XCUIApplication) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func test01OnboardingScreenLayoutAndPrivacyCopy() {
        let app = XCUIApplication()
        app.launchArguments = ["--uitest-signed-out"]
        app.launch()

        XCTAssertTrue(app.staticTexts["Sprezzo"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["EXIF и GPS удаляются на iPhone до отправки"].exists)
        captureScreenshot(named: "01-onboarding", app: app)
    }

    func test02SignedInUserJourneyAndAllCoreScreens() {
        let app = XCUIApplication()
        app.launchArguments = ["--uitest-signed-in"]
        app.launch()

        // 1. Looks home feed
        XCTAssertTrue(app.staticTexts["Наполнить шкаф из архива Фото"].waitForExistence(timeout: 8))
        XCTAssertTrue(app.buttons["Детали и вопрос"].waitForExistence(timeout: 5))
        captureScreenshot(named: "02-looks-feed", app: app)

        // 2. Look detail + follow-up Q&A + feedback
        app.buttons["Детали и вопрос"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Детали образа"].waitForExistence(timeout: 5))

        let qaInput = app.textFields["qa_input"]
        if !qaInput.isHittable {
            app.swipeUp()
        }
        XCTAssertTrue(qaInput.waitForExistence(timeout: 5))
        qaInput.tap()
        qaInput.typeText("Do suede loafers work?\n")
        app.buttons["qa_submit"].tap()

        let answerText = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "лоферы")).firstMatch
        XCTAssertTrue(answerText.waitForExistence(timeout: 5))
        captureScreenshot(named: "03-look-detail-qa", app: app)

        // 3. Transition to Step 6 Ghost Overlay Mirror Camera
        let afterCheckBtn = app.buttons["Снять после правки (Ghost Overlay)"]
        for _ in 0..<3 where !afterCheckBtn.isHittable {
            app.swipeDown()
        }
        XCTAssertTrue(afterCheckBtn.waitForExistence(timeout: 5))
        afterCheckBtn.tap()

        XCTAssertTrue(app.navigationBars["До → После"].waitForExistence(timeout: 5))
        // Dismiss iOS Camera permission alert on Simulator so screenshot shows the clean Ghost Overlay screen
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        if springboard.alerts.buttons["Allow"].waitForExistence(timeout: 3) {
            springboard.alerts.buttons["Allow"].tap()
        } else if springboard.alerts.buttons["Don’t Allow"].exists {
            springboard.alerts.buttons["Don’t Allow"].tap()
        }
        XCTAssertTrue(app.staticTexts["Прозрачность силуэта «До»"].waitForExistence(timeout: 5))
        captureScreenshot(named: "04-mirror-camera-ghost", app: app)

        // 4. Closet tab + 1-tap item confirmation
        app.tabBars.buttons["Шкаф"].tap()
        XCTAssertTrue(app.navigationBars["Шкаф"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Тёмно-синий структурный пиджак"].waitForExistence(timeout: 5))
        if app.buttons["Подтвердить"].exists {
            app.buttons["Подтвердить"].firstMatch.tap()
        }
        captureScreenshot(named: "05-closet", app: app)

        // 5. On-device Photo Archive Outfit Scanner sheet
        let openArchiveBtn = app.buttons["open_archive_from_closet"]
        XCTAssertTrue(openArchiveBtn.waitForExistence(timeout: 5))
        openArchiveBtn.tap()
        XCTAssertTrue(app.navigationBars["Поиск в архиве"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["100% локальный поиск на iPhone"].exists)
        app.buttons["6 мес"].tap()
        captureScreenshot(named: "06-archive-scan", app: app)

        // 6. Close Archive sheet and verify Link with @SprezzoBot sheet
        app.buttons["Закрыть"].tap()
        let openLinkBtn = app.buttons["open_link_telegram_sheet"]
        XCTAssertTrue(openLinkBtn.waitForExistence(timeout: 5))
        openLinkBtn.tap()
        XCTAssertTrue(app.navigationBars["Связать с Telegram"].waitForExistence(timeout: 5))
        let linkInput = app.textFields["link_code_input"]
        XCTAssertTrue(linkInput.waitForExistence(timeout: 5))
        linkInput.tap()
        linkInput.typeText("LNK-AB12-CD34\n")
        app.buttons["link_code_submit"].tap()
        XCTAssertTrue(app.staticTexts["Готово! Шкаф и образы из @SprezzoBot объединены."].waitForExistence(timeout: 5))
        captureScreenshot(named: "07-link-telegram", app: app)

        // 7. Weekly Digest sheet
        app.buttons["Закрыть"].tap()
        let openDigestBtn = app.buttons["open_digest_sheet"]
        XCTAssertTrue(openDigestBtn.waitForExistence(timeout: 5))
        openDigestBtn.tap()
        XCTAssertTrue(app.navigationBars["Итоги недели"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Топ-1 образ (офис)"].waitForExistence(timeout: 5))
        captureScreenshot(named: "08-weekly-digest", app: app)

        // 8. Travel Capsule sheet
        app.buttons["Закрыть"].tap()
        let openCapsuleBtn = app.buttons["open_capsule_sheet"]
        XCTAssertTrue(openCapsuleBtn.waitForExistence(timeout: 5))
        openCapsuleBtn.tap()
        XCTAssertTrue(app.navigationBars["Капсула в поездку"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["В чемодан (2)"].waitForExistence(timeout: 5))
        captureScreenshot(named: "09-travel-capsule", app: app)
    }
}
