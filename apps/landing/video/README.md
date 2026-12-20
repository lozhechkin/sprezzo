# Sprezzo 3-Language AI-Avatar Promo Video Package (EN / RU / DE)

This directory contains the reproducible production spec, localized voiceover scripts, storyboard, and publishing workflow for the three localized promo videos embedded on `sprezzo.style`.

## Files
- [`spec.json`](spec.json) — Machine-readable source of truth for all 3 locales (`en`, `ru`, `de`), scene timecodes, voice/avatar directions, and subtitle lines. The landing build script (`apps/landing/scripts/build.mjs`) compiles `spec.json` directly into WebVTT caption tracks (`dist/assets/videos/sprezzo-promo-{en,ru,de}.vtt`) and interactive storyboard fallback cards.
- [`storyboard.md`](storyboard.md) — Shot-by-shot visual composition, Tailor's Ledger visual grammar, and studio/Veo prompts.
- [`scripts/en.md`](scripts/en.md), [`scripts/ru.md`](scripts/ru.md), [`scripts/de.md`](scripts/de.md) — Ready-to-record localized scripts.

## Rendering the 3 Final MP4 Assets (HeyGen / Synthesia / Veo)
Because photorealistic AI-avatar lip-sync rendering requires an external studio account, the landing page ships with bespoke localized SVG posters, generated WebVTT caption tracks, and an interactive storyboard preview fallback until the rendered `.mp4` files are placed in `apps/landing/src/assets/videos/`:

1. Open your studio project (HeyGen, Synthesia, or Veo + TTS pipeline) and render 3 `1920x1080` (`16:9`) videos using `scripts/en.md`, `scripts/ru.md`, and `scripts/de.md` without baked-in captions.
2. Optimize each rendered file for fast web streaming (`faststart`, H.264 High, AAC 128k):
   ```bash
   for lang in en ru de; do
     ffmpeg -y -i "raw-sprezzo-${lang}.mp4" \
       -c:v libx264 -profile:v high -level 4.1 -pix_fmt yuv420p -crf 21 -preset slow \
       -c:a aac -b:a 128k -movflags +faststart \
       "apps/landing/src/assets/videos/sprezzo-promo-${lang}.mp4"
   done
   ```
3. Rebuild the static site and verify the bundle:
   ```bash
   npm run build:landing
   npm test
   ```
   `apps/landing/scripts/build.mjs` automatically copies any `.mp4` files from `apps/landing/src/assets/videos/` into `apps/landing/dist/assets/videos/` and switches each locale page's video slot to direct HTML5 `<video>` playback with its localized `.vtt` caption track.
