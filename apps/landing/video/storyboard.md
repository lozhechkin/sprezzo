# Sprezzo Promo Video Storyboard (45s · EN / RU / DE)

## Visual Grammar ("Tailor's Ledger")
- **Palette:** Warm Parchment `#f6f1e7`, Linen Surface `#fbf8f2`, Espresso Ink `#2c221b`, Muted Walnut `#6c5b4d`, Brushed Brass `#b58214`.
- **Lighting:** Soft architectural north-window daylight, 35mm shallow depth of field, warm natural grain. Zero neon glow, zero purple-blue SaaS gradients, zero stock-fashion hype.
- **Host / Avatar:** Editorial wardrobe advisor (late 30s), unstructured navy wool blazer over cream fine-gauge knit, calm direct eye contact, understated hand gestures, ~135 WPM delivery.
- **Formats:**
  - Primary Web Embed: `1920x1080` (`16:9`, H.264 High Profile, 30fps, AAC 128kbps, `-movflags +faststart`).
  - Optional Social Cutdown: `1080x1920` (`9:16`, safe-zone centered avatar + lower third above bottom 25%).

## Shot-by-Shot Breakdown

| Scene | Timecode | Camera / Visual Composition | UI / Graphic Overlay | Objective |
|---|---|---|---|---|
| **S1 — Hook** | `0:00–0:07` | Medium close-up of avatar host in warm sunlit architectural studio. Slow 3% push-in. | Brass hairline rule + `SPREZZO · PRIVATE PREVIEW` + localized 2-line title | Contrast Sprezzo against tedious 100-item cataloguing apps. |
| **S2 — Critique 2.0** | `0:07–0:16` | Host shifts left (40%); clean Telegram chat frame slides in right (60%) showing mirror selfie + structured 4-line Critique 2.0 card (`Score 8/10`, `What works`, `Constraint [taste]`, `Try next`). | Monospace badge `CRITIQUE 2.0 · 8/10` | Show immediate, honest value from one selfie. |
| **S3 — Passive Closet** | `0:16–0:25` | Full-bleed clean UI cut of Sprezzo Mini App (`Tailor's Ledger`) extracting `JCKT-001` & `PANT-001`; thumb taps `✓ Confirm`. | `PASSIVE CLOSET · 1-TAP` | Prove zero-chore closet creation and zero purchase pushing. |
| **S4 — Tier 0 Utility** | `0:25–0:33` | 3 crisp ledger cards fanning left-to-right: `/outfit`, `/capsule 3`, `/digest` highlighting underworn gems. | `TIER 0 · $0 FROM YOUR REAL CLOSET` | Demonstrate long-term daily & travel utility. |
| **S5 — Privacy Proof** | `0:33–0:40` | Minimalist architectural diagram on `#fbf8f2`: binary EXIF/GPS strip → isolated tenant vault → 1-click `/delete_me`. | `ZERO-EXIF · NO FACE ID · MIT OPEN SOURCE` | Eliminate privacy objections upfront. |
| **S6 — Invitation CTA** | `0:40–0:45` | Return to host for final calm beat; dissolve to parchment end-card with Sprezzo mark and `sprezzo.style`. | `sprezzo.style` + localized waitlist CTA | Drive private preview waitlist signups. |

## External Render Prompts (HeyGen / Synthesia / Google Veo)

### Avatar Studio Setup (HeyGen / Synthesia)
- **Avatar:** Editorial host, smart-casual navy wool blazer, ivory knit crew-neck, warm plaster background.
- **Voice Pacing:** `0.97x`–`1.0x`, calm conversational intonation, brief `350ms` pause between scenes.
- **Captions:** Disable baked-in captions so the landing page renders crisp accessible HTML5 `<track>` WebVTT captions (`dist/assets/videos/sprezzo-promo-{en,ru,de}.vtt`).

### B-Roll / Motion Prompt (Google Veo / Runway)
> Warm editorial daylight interior of a quiet European tailoring studio, natural linen drapes, brushed brass accents, folded charcoal wool flannel and navy blazer on a pale oak table, subtle slow dolly motion, 35mm film lens, realistic texture, muted warm color grading `#f6f1e7` and `#2c221b`, no text, no logos.
