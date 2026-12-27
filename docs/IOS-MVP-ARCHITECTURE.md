# Sprezzo iOS MVP Architecture (Native SwiftUI over Existing Cloudflare Worker API)

**Date:** 2026-12-27  
**Status:** Active Blueprint + SwiftUI Scaffold (`apps/ios/`)  
**Target:** TestFlight F&F Build (iOS 17+)

---

## 1. Why Native iOS Alongside `@SprezzoBot`

Telegram served well for rapid validation, but creates hard UX ceilings for a visual outfit stylist:
- No full-length mirror camera with framing guides or **Step 6 ghost overlay** (translucent silhouette of the previous look when verifying an adjustment).
- Chat thread conflates legal consent, reviews, 1-tap garment confirmations, and follow-up questions.
- Users hesitate to send full-length mirror photos to a messaging app.

The core product backend (`apps/api`, D1 `TenantScopedRepo`, R2 zero-EXIF media, `packages/prompts`, `ProductAIGateway`) is **already decoupled from Telegram**. `@SprezzoBot` remains alive as a lightweight funnel while the native SwiftUI app becomes the primary daily experience.

---

## 2. Backend Contract Additions (Backward-Compatible)

Existing endpoints reused as-is:
- `GET /health`
- `GET /api/legal?lang={ru|en|de}`
- `GET /api/me/profile`
- `GET /api/me/looks`
- `GET /api/me/wardrobe`
- `POST /api/me/wardrobe/:itemId/confirm`
- `GET /api/me/digest`
- `GET /api/me/capsule?days=N&occasion=...`
- `POST /api/me/style` / `DELETE /api/me/style`
- `POST /api/me/feedback`
- `DELETE /api/me/account`

Minimal additions required for non-Telegram clients:
1. **Independent Auth (`POST /api/auth/apple` & `POST /api/auth/session`):**
   - Verifies Apple Identity Token (`JWKS` from `appleid.apple.com`) or email magic link.
   - Issues short-lived HMAC/JWT session token accepted alongside `X-Telegram-Init-Data` in `requireMiniAppTenant`.
   - Maps to the same opaque `tenant_id` table (`tenants`), with optional one-time account linking from `@SprezzoBot` so users keep their wardrobe history.
2. **Direct Photo Analysis (`POST /api/me/looks/analyze`):**
   - Accepts sanitized JPEG (already EXIF-stripped on device; server re-strips as defense-in-depth).
   - Optional fields: `occasion`, `beforeLookId` (Step 6 Before → After link), `locale`.
   - Runs the exact same `ProductAIGateway.analyzeMorningSelfie(...)` and FinOps ledger (`<= $0.05/session`).
3. **Follow-up Question (`POST /api/me/looks/:lookId/ask`):**
   - Calls `ProductAIGateway.answerOutfitQuestion(...)` (Tier 1, `~$0.002–0.005/question`).

---

## 3. On-Device Privacy Wedge (Stronger Than Server-Only Promises)

1. **Pre-upload EXIF/GPS strip:** SwiftUI client re-encodes JPEG via `ImageIO` without metadata before sending any bytes.
2. **Optional On-Device Face Blur (`Vision` `VNDetectFaceRectanglesRequest`):** Performed strictly on the iPhone CPU/Neural Engine prior to upload — the raw face never leaves the device.
3. **Zero biometrics, 1-tap Delete Account:** Wired directly to `DELETE /api/me/account`.
4. **On-Device Photo Archive Outfit Finder (`PhotoArchiveScanner.swift` + `ArchiveScanView.swift`):**
   - Scans recent Apple Photos (`30d` / `90d` / `6m` / `1y`, supporting `.authorized` and `.limited` access) strictly on-device via `PHImageManager` fast local thumbnails (`isNetworkAccessAllowed = false`) + Apple Vision (`VNDetectHumanRectanglesRequest` + `VNDetectHumanBodyPoseRequest`).
   - Filters out screenshots, portraits, and crowds; keeps solo full-body (`full_body`) and 3/4 (`three_quarter`) outfit shots and deduplicates rapid mirror-selfie bursts within a 3-minute window.
   - Zero photos leave the iPhone during scanning. Only user-checked candidates are fetched at full resolution, sanitized by `ImagePrivacyProcessor` (EXIF/GPS strip + optional Vision face blur), and sent to `POST /api/me/looks/analyze` with `importMode: "archive"` and date-only `capturedDate` (`YYYY-MM-DD`).

---

## 4. Core User Journey & Design System (`LDS v1` `warm-utility`)

- **Palette:** `#F7F3EA` warm paper ground, `#FFFFFF` flat surface, `#1C1A17` ink, `#8B6B2E` brass accent (single product accent), `1px` crisp dividers, `tabular-nums`, `>= 44pt` touch targets. Zero blur/neon/AI gradients.
- **3 Focused Tabs:**
  1. **Looks:** latest critique cards + side-by-side **Before → After** badge/delta (`7/10 → 9/10`), quick follow-up question input, and 1-tap **Verify after change** CTA.
  2. **Mirror Camera:** full-length guide frame + optional **Ghost Overlay** of `beforeLook` at 25% opacity for Step 6 verification.
  3. **Closet:** 1-tap garment confirmation, wear counts, 7-day digest, and travel capsule builder.

---

## 5. Rollout Plan (TestFlight MVP)

1. **Phase 1 (Done · PR #44):** Blueprint + clean SwiftUI scaffold (`apps/ios/`).
2. **Phase 2 (Done):** Backend `POST /api/auth/apple` (RS256 Apple JWKS + stateless `spz1.*` Bearer tokens), `POST /api/me/looks/analyze`, `POST /api/me/looks/:lookId/ask`, `POST /api/me/looks/:lookId/feedback`, `POST /api/me/invites/redeem`, on-device `ImagePrivacyProcessor.swift` (EXIF strip + Vision face blur), and full SQLite D1 E2E test suite (`tests/ios-api-auth-and-analyze.test.ts`).
3. **Phase 3 (Done · Ready for Mac/TestFlight):** Live `AVFoundation` mirror camera + adjustable 25% Step 6 Ghost Overlay + 3s timer + `PhotosPicker`, Sign in with Apple + Keychain `spz1.*` session (`AppSessionStore`), Look Detail + follow-up Q&A sheet, live Closet + 1-tap Delete Account, XcodeGen `project.yml` + `Info.plist` + `Sprezzo.entitlements`, Swift XCTest suite, and automated `macos-15` Xcode iOS Simulator CI (`.github/workflows/ios-ci.yml`). Only remaining step: sign with Apple Developer Team in Xcode and archive to TestFlight.
