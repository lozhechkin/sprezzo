# Sprezzo Native iOS App (iOS 17+ / SwiftUI)

Native iPhone client for the Sprezzo Cloudflare Worker API (`https://sprezzo-api.alozhechkin.workers.dev`), built with **LDS v1 (`warm-utility`)** and privacy-first on-device processing.

## Key Capabilities
- **Sign in with Apple + Keychain Session (`spz1.*`):** Zero PII stored; supports Legal Consent and F&F invite redemption.
- **Live Mirror Camera + Step 6 Ghost Overlay:** `AVFoundation` camera with 3-second self-timer, 1px full-length frame guide, adjustable 25% previous-look silhouette overlay for **Before → After**, and `PhotosPicker` fallback.
- **On-Device Photo Archive Outfit Finder:** `PHPhotoLibrary` (supports `.limited` access) + Apple Vision (`VNDetectHumanRectanglesRequest` + `VNDetectHumanBodyPoseRequest`) scans past photos strictly on-device, collapses 3-minute bursts, and uploads only user-selected frames.
- **On-Device Privacy Pre-Processor (`ImagePrivacyProcessor`):** Strips EXIF/GPS and optionally blurs detected faces via Vision + CoreImage before any bytes leave the iPhone.
- **Look Detail & Contextual Follow-up Q&A:** Direct questions to `/api/me/looks/:lookId/ask`, Step 6 feedback telemetry, live Closet item confirmation, Weekly Digest (`/api/me/digest`), Travel Capsule (`/api/me/capsule`), `@SprezzoBot` `/link` account sync, and 1-tap Delete Account.

## Product Scope & Non-Goals (MVP)
- **In scope (3 primary tabs):** `Образы` (critique feed + Q&A + Before→After entry), `Снять` (live mirror camera + Ghost Overlay + PhotosPicker), and `Шкаф` (passive wardrobe confirmation + on-device Archive Search + Weekly Digest + Travel Capsule + `/link` sync + Delete Account).
- **Non-Goals for iOS MVP:** shopping recommendations/affiliate feeds, social/public profiles, manual garment catalog uploads, cloud face recognition, or duplicating `@SprezzoBot` admin commands inside the mobile client.

## Build & Run on Mac (Xcode 16+)

```bash
brew install xcodegen
cd apps/ios
xcodegen generate
open Sprezzo.xcodeproj
```

1. Select the `Sprezzo` target → **Signing & Capabilities** → pick your Apple Developer Team (Sign in with Apple capability is pre-declared in `Sprezzo/Sprezzo.entitlements`).
2. Press **Run (⌘R)** on Simulator or physical iPhone, or **Product → Archive** to upload to **TestFlight**.
3. On the Cloudflare Worker, optionally set `APPLE_BUNDLE_ID=app.sprezzo.ios` to lock Apple JWT audience validation to your exact Bundle ID.
