import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const srcDir = join(rootDir, 'src');
const videoDir = join(rootDir, 'video');
const distDir = join(rootDir, 'dist');

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildWebVtt(scenes) {
  const lines = ['WEBVTT', ''];
  for (const s of scenes) {
    lines.push(`${s.id}`);
    lines.push(`${s.start} --> ${s.end}`);
    lines.push(s.voiceover);
    lines.push('');
  }
  return lines.join('\n');
}

function buildPosterSvg(localeKey, localeCopy, videoLocale) {
  const subtitle =
    localeKey === 'ru'
      ? '45 сек · AI-Аватар · Критика 2.0 + Пассивный гардероб'
      : localeKey === 'de'
        ? '45 Sek. · KI-Avatar · Kritik 2.0 + Passiver Kleiderschrank'
        : '45s · AI-Avatar Walkthrough · Critique 2.0 + Passive Closet';
  const badge =
    localeKey === 'ru'
      ? 'ЗАКРЫТОЕ ПРЕВЬЮ · SPREZZO.STYLE'
      : localeKey === 'de'
        ? 'PRIVATE PREVIEW · SPREZZO.STYLE'
        : 'PRIVATE PREVIEW · SPREZZO.STYLE';
  const headline = videoLocale.scenes[0]?.onScreenText || 'Sprezzo';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720" role="img" aria-label="${esc(localeCopy.video.h2)}">
  <rect width="1280" height="720" fill="#211c17" />
  <rect x="36" y="36" width="1208" height="648" rx="12" fill="none" stroke="#b58214" stroke-opacity="0.55" stroke-width="2" />
  <line x1="88" y1="138" x2="1192" y2="138" stroke="#362e26" stroke-width="1" />
  <text x="88" y="106" fill="#d9a738" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" letter-spacing="3" font-weight="700">${esc(badge)}</text>
  <text x="1192" y="106" text-anchor="end" fill="#b09f8c" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" font-weight="600">${esc(localeKey.toUpperCase())} · 16:9</text>
  <text x="88" y="295" fill="#f6f1e7" font-family="Georgia, 'Times New Roman', serif" font-size="64" font-weight="700">Sprezzo</text>
  <text x="88" y="370" fill="#f1e9dc" font-family="Georgia, 'Times New Roman', serif" font-size="36">${esc(headline)}</text>
  <text x="88" y="424" fill="#b09f8c" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="24">${esc(subtitle)}</text>
  <g transform="translate(88, 505)">
    <rect x="0" y="0" width="236" height="62" rx="6" fill="#d9a738" />
    <polygon points="34,20 34,42 54,31" fill="#171411" />
    <text x="70" y="38" fill="#171411" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="20" font-weight="700">00:45 · ${esc(localeKey.toUpperCase())}</text>
  </g>
  <g transform="translate(830, 210)">
    <rect x="0" y="0" width="360" height="360" rx="8" fill="#2a231c" stroke="#362e26" stroke-width="1.5" />
    <text x="24" y="42" fill="#d9a738" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14" font-weight="700">TAILOR'S LEDGER · 8/10</text>
    <line x1="24" y1="60" x2="336" y2="60" stroke="#362e26" stroke-width="1" />
    <text x="24" y="102" fill="#b09f8c" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13">JCKT-001 · NAVY WOOL BLAZER</text>
    <text x="24" y="138" fill="#b09f8c" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13">PANT-001 · GREY FLANNEL</text>
    <text x="24" y="174" fill="#b09f8c" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13">KNIT-002 · CREAM MERINO</text>
    <line x1="24" y1="214" x2="336" y2="214" stroke="#362e26" stroke-width="1" />
    <text x="24" y="256" fill="#f1e9dc" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="17" font-weight="600">Zero-EXIF · No Face ID</text>
    <text x="24" y="290" fill="#b09f8c" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="16">Tier 0 ($0): /outfit · /capsule</text>
    <text x="24" y="324" fill="#d9a738" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="15">sprezzo.style</text>
  </g>
</svg>
`;
}

function buildOgSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" role="img" aria-label="Sprezzo — Honest AI Stylist & Passive Wardrobe">
  <rect width="1200" height="630" fill="#f6f1e7" />
  <rect x="36" y="36" width="1128" height="558" rx="10" fill="#fbf8f2" stroke="#dfd3c0" stroke-width="2" />
  <rect x="84" y="88" width="54" height="54" rx="8" fill="#2c221b" />
  <circle cx="122" cy="105" r="4" fill="#d9a738" />
  <text x="156" y="124" fill="#b58214" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" letter-spacing="3" font-weight="700">TAILOR'S LEDGER · PRIVATE PREVIEW</text>
  <text x="84" y="275" fill="#2c221b" font-family="Georgia, 'Times New Roman', serif" font-size="78" font-weight="700">Sprezzo</text>
  <text x="84" y="352" fill="#2c221b" font-family="Georgia, 'Times New Roman', serif" font-size="38">Honest AI Stylist &amp; Passive Wardrobe</text>
  <text x="84" y="418" fill="#6c5b4d" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="25">One morning mirror selfie · Critique 2.0 · Zero-EXIF · Zero Face ID · MIT Open Source</text>
  <text x="84" y="528" fill="#b58214" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="24" font-weight="700">sprezzo.style · EN / RU / DE</text>
</svg>
`;
}

function renderHtml(copy, videoLocale, hasMp4) {
  const langLinks = [
    { code: 'en', label: 'EN', href: '/' },
    { code: 'ru', label: 'RU', href: '/ru/' },
    { code: 'de', label: 'DE', href: '/de/' },
  ];

  const switcherHtml = langLinks
    .map(
      (l) =>
        `<a href="${l.href}" hreflang="${l.code}"${l.code === copy.lang ? ' aria-current="page"' : ''}>${l.label}</a>`
    )
    .join('');

  const proofsHtml = copy.hero.proofs.map((p) => `<li>${esc(p)}</li>`).join('\n            ');
  const chipsHtml = copy.ledger.chips
    .map((c) => `<span class="chip"><strong>${esc(c.code)}</strong> ${esc(c.label)}</span>`)
    .join('\n              ');

  const stepsHtml = copy.how.steps
    .map(
      (s) => `<article class="card">
            <span class="step-num">${esc(s.num)}</span>
            <h3>${esc(s.title)}</h3>
            <p>${esc(s.body)}</p>
          </article>`
    )
    .join('\n          ');

  const pillarsHtml = copy.privacy.pillars
    .map(
      (p) => `<article class="card">
            <h3>${esc(p.title)}</h3>
            <p>${esc(p.body)}</p>
          </article>`
    )
    .join('\n          ');

  const posterUrl = `/assets/${videoLocale.posterFile}`;
  const videoUrl = `/assets/videos/${videoLocale.outputFile}`;
  const vttUrl = `/assets/videos/${videoLocale.captionFile}`;

  const videoStageHtml = hasMp4
    ? `<video controls preload="metadata" poster="${esc(posterUrl)}">
            <source src="${esc(videoUrl)}" type="video/mp4" />
            <track kind="captions" src="${esc(vttUrl)}" srclang="${esc(copy.lang)}" label="${esc(copy.video.captionTrackLabel)}" default />
          </video>`
    : `<img src="${esc(posterUrl)}" alt="${esc(copy.video.h2)}" width="1280" height="720" loading="lazy" />`;

  const sceneTabsHtml = videoLocale.scenes
    .map(
      (sc, idx) =>
        `<button type="button" class="scene-tab" role="tab" data-scene-tab="${esc(sc.id)}" aria-selected="${idx === 0 ? 'true' : 'false'}">${esc(sc.id)} · ${esc(sc.start.slice(0, 5))}</button>`
    )
    .join('\n            ');

  const scenePanelsHtml = videoLocale.scenes
    .map(
      (sc, idx) => `<div class="scene-card" role="tabpanel" data-scene-panel="${esc(sc.id)}"${idx === 0 ? '' : ' hidden'}>
              <p class="mono">${esc(sc.start.slice(0, 5))}–${esc(sc.end.slice(0, 5))} · ${esc(sc.onScreenText)}</p>
              <p class="scene-quote">“${esc(sc.voiceover)}”</p>
              <p class="scene-visual"><strong>${esc(copy.video.visualLabel)}</strong> ${esc(sc.visual)}</p>
            </div>`
    )
    .join('\n            ');

  return `<!doctype html>
<html lang="${esc(copy.lang)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(copy.title)}</title>
    <meta name="description" content="${esc(copy.description)}" />
    <link rel="canonical" href="${esc(copy.canonical)}" />
    <link rel="alternate" hreflang="en" href="https://sprezzo.style/" />
    <link rel="alternate" hreflang="ru" href="https://sprezzo.style/ru/" />
    <link rel="alternate" hreflang="de" href="https://sprezzo.style/de/" />
    <link rel="alternate" hreflang="x-default" href="https://sprezzo.style/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Sprezzo" />
    <meta property="og:title" content="${esc(copy.title)}" />
    <meta property="og:description" content="${esc(copy.description)}" />
    <meta property="og:url" content="${esc(copy.canonical)}" />
    <meta property="og:image" content="https://sprezzo.style/assets/og-sprezzo.svg" />
    <link rel="icon" type="image/svg+xml" href="/assets/brand-mark.svg" />
    <link rel="stylesheet" href="/assets/styles.css" />
  </head>
  <body>
    <header class="site-header">
      <div class="wrap header-inner">
        <a class="brand" href="${esc(copy.path)}">
          <img src="/assets/brand-mark.svg" alt="Sprezzo" width="34" height="34" />
          <span>
            <span class="brand-name">Sprezzo</span>
            <span class="brand-sub">Tailor's Ledger</span>
          </span>
        </a>
        <nav class="header-nav" aria-label="Primary">
          <a class="nav-link" href="#how">${esc(copy.nav.how)}</a>
          <a class="nav-link" href="#video">${esc(copy.nav.video)}</a>
          <a class="nav-link" href="#privacy">${esc(copy.nav.privacy)}</a>
          <a class="nav-link" href="#waitlist">${esc(copy.nav.waitlist)}</a>
          <div class="lang-switcher" aria-label="Language switcher">${switcherHtml}</div>
        </nav>
      </div>
    </header>

    <main>
      <section class="hero">
        <div class="wrap hero-grid">
          <div>
            <p class="eyebrow">${esc(copy.hero.eyebrow)}</p>
            <h1>${esc(copy.hero.h1)}</h1>
            <p class="lead">${esc(copy.hero.lead)}</p>
            <div class="cta-row">
              <a class="btn btn-primary" href="#waitlist">${esc(copy.hero.ctaPrimary)}</a>
              <a class="btn btn-secondary" href="#video">${esc(copy.hero.ctaSecondary)}</a>
            </div>
            <ul class="proof-strip">
              ${proofsHtml}
            </ul>
          </div>

          <aside class="ledger-card" aria-label="${esc(copy.ledger.kicker)}">
            <div class="ledger-head">
              <div>
                <div class="mono">${esc(copy.ledger.kicker)}</div>
                <div class="mono">${esc(copy.ledger.occasion)}</div>
              </div>
              <span class="badge-score">${esc(copy.ledger.score)}</span>
            </div>
            <dl class="verdict-list">
              <dt>${esc(copy.ledger.whatWorksLabel)}</dt>
              <dd>${esc(copy.ledger.whatWorks)}</dd>
              <dt>${esc(copy.ledger.constraintLabel)}</dt>
              <dd>${esc(copy.ledger.constraint)}</dd>
              <dt>${esc(copy.ledger.probeLabel)}</dt>
              <dd>${esc(copy.ledger.probe)}</dd>
            </dl>
            <div class="garment-chips">
              ${chipsHtml}
            </div>
          </aside>
        </div>
      </section>

      <section class="section" id="how">
        <div class="wrap">
          <div class="section-head">
            <p class="section-kicker">${esc(copy.how.kicker)}</p>
            <h2>${esc(copy.how.h2)}</h2>
            <p class="section-sub">${esc(copy.how.sub)}</p>
          </div>
          <div class="cards-3">
            ${stepsHtml}
          </div>
        </div>
      </section>

      <section class="section" id="video">
        <div class="wrap">
          <div class="section-head">
            <p class="section-kicker">${esc(copy.video.kicker)}</p>
            <h2>${esc(copy.video.h2)}</h2>
            <p class="section-sub">${esc(copy.video.sub)}</p>
          </div>
          <div class="video-shell" data-video-slot="${esc(copy.lang)}" data-video-src="${esc(videoUrl)}" data-vtt-src="${esc(vttUrl)}">
            <div class="video-stage">
              ${videoStageHtml}
            </div>
            <div class="video-meta-bar">
              <span class="mono">${esc(hasMp4 ? copy.video.statusMp4Ready : copy.video.statusStoryboard)}</span>
              <a class="mono" href="${esc(vttUrl)}">WebVTT (${esc(copy.lang.toUpperCase())})</a>
            </div>
            <div class="storyboard-panel">
              <div class="scene-tabs" role="tablist" aria-label="Storyboard scenes">
                ${sceneTabsHtml}
              </div>
              ${scenePanelsHtml}
            </div>
          </div>
        </div>
      </section>

      <section class="section" id="privacy">
        <div class="wrap">
          <div class="section-head">
            <p class="section-kicker">${esc(copy.privacy.kicker)}</p>
            <h2>${esc(copy.privacy.h2)}</h2>
            <p class="section-sub">${esc(copy.privacy.sub)}</p>
          </div>
          <div class="cards-2">
            ${pillarsHtml}
          </div>
        </div>
      </section>

      <section class="section" id="waitlist">
        <div class="wrap">
          <div class="waitlist-box">
            <p class="section-kicker">${esc(copy.waitlist.kicker)}</p>
            <h2>${esc(copy.waitlist.h2)}</h2>
            <p class="section-sub">${esc(copy.waitlist.sub)}</p>
            <form
              action="/api/waitlist"
              method="post"
              novalidate
              data-waitlist-form
              data-locale="${esc(copy.lang)}"
              data-msg-invalid="${esc(copy.waitlist.messages.invalid)}"
              data-msg-sending="${esc(copy.waitlist.messages.sending)}"
              data-msg-success="${esc(copy.waitlist.messages.success)}"
              data-msg-duplicate="${esc(copy.waitlist.messages.duplicate)}"
              data-msg-ratelimit="${esc(copy.waitlist.messages.ratelimit)}"
              data-msg-error="${esc(copy.waitlist.messages.error)}"
            >
              <div class="form-grid">
                <div class="field">
                  <label for="wl-email">${esc(copy.waitlist.emailLabel)}</label>
                  <input id="wl-email" name="email" type="email" autocomplete="email" required placeholder="${esc(copy.waitlist.emailPlaceholder)}" />
                </div>
                <div class="field">
                  <label for="wl-ref">${esc(copy.waitlist.noteLabel)}</label>
                  <input id="wl-ref" name="referralSource" type="text" maxlength="120" placeholder="${esc(copy.waitlist.notePlaceholder)}" />
                </div>
                <div class="hp-field" aria-hidden="true">
                  <label for="wl-website">Website</label>
                  <input id="wl-website" name="website" type="text" tabindex="-1" autocomplete="off" />
                </div>
              </div>
              <div class="form-actions">
                <button type="submit" class="btn btn-primary">${esc(copy.waitlist.submitBtn)}</button>
              </div>
              <p class="form-status" role="status" aria-live="polite" data-waitlist-status></p>
              <p class="fine-print">${esc(copy.waitlist.finePrint)}</p>
            </form>
          </div>
        </div>
      </section>
    </main>

    <footer class="site-footer">
      <div class="wrap footer-inner">
        <span>${esc(copy.footer.tagline)}</span>
        <div class="footer-links">
          <a href="https://github.com/lozhechkin/sprezzo" rel="noopener noreferrer">${esc(copy.footer.github)}</a>
          <span>${esc(copy.footer.legal)}</span>
          <a href="/" hreflang="en">EN</a>
          <a href="/ru/" hreflang="ru">RU</a>
          <a href="/de/" hreflang="de">DE</a>
        </div>
      </div>
    </footer>

    <script src="/assets/app.js" defer></script>
  </body>
</html>
`;
}

function collectFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else out.push(full);
  }
  return out;
}

export function buildLanding() {
  const locales = JSON.parse(readFileSync(join(srcDir, 'content', 'locales.json'), 'utf-8'));
  const videoSpec = JSON.parse(readFileSync(join(videoDir, 'spec.json'), 'utf-8'));

  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(join(distDir, 'assets', 'videos'), { recursive: true });
  mkdirSync(join(distDir, 'ru'), { recursive: true });
  mkdirSync(join(distDir, 'de'), { recursive: true });

  // Copy static root files (_headers, robots.txt, sitemap.xml) & assets
  for (const name of ['_headers', 'robots.txt', 'sitemap.xml']) {
    copyFileSync(join(srcDir, name), join(distDir, name));
  }
  for (const name of ['styles.css', 'app.js', 'brand-mark.svg']) {
    copyFileSync(join(srcDir, 'assets', name), join(distDir, 'assets', name));
  }
  writeFileSync(join(distDir, 'assets', 'og-sprezzo.svg'), buildOgSvg(), 'utf-8');

  // Generate localized WebVTT caption tracks, bespoke SVG posters, copy any rendered MP4s, and emit HTML pages
  for (const localeKey of ['en', 'ru', 'de']) {
    const copy = locales[localeKey];
    const videoLocale = videoSpec.locales[localeKey];

    // Write WebVTT captions directly from video/spec.json
    writeFileSync(
      join(distDir, 'assets', 'videos', videoLocale.captionFile),
      buildWebVtt(videoLocale.scenes),
      'utf-8'
    );

    // Write localized editorial SVG video poster
    writeFileSync(
      join(distDir, 'assets', videoLocale.posterFile),
      buildPosterSvg(localeKey, copy, videoLocale),
      'utf-8'
    );

    // If an externally rendered .mp4 exists in src/assets/videos/, copy it into dist/assets/videos/
    const srcMp4 = join(srcDir, 'assets', 'videos', videoLocale.outputFile);
    const hasMp4 = existsSync(srcMp4);
    if (hasMp4) {
      copyFileSync(srcMp4, join(distDir, 'assets', 'videos', videoLocale.outputFile));
    }

    const html = renderHtml(copy, videoLocale, hasMp4);
    const targetPath = localeKey === 'en' ? join(distDir, 'index.html') : join(distDir, localeKey, 'index.html');
    writeFileSync(targetPath, html, 'utf-8');
  }

  // Emit reproducible SHA-256 build manifest
  const builtFiles = collectFiles(distDir).sort();
  const manifest = {
    site: 'sprezzo.style',
    locales: ['en', 'ru', 'de'],
    files: Object.fromEntries(
      builtFiles.map((filePath) => {
        const rel = relative(distDir, filePath).replace(/\\/g, '/');
        const sha = createHash('sha256').update(readFileSync(filePath)).digest('hex');
        return [rel, { sha256: sha, bytes: readFileSync(filePath).byteLength }];
      })
    ),
  };
  writeFileSync(join(distDir, 'build-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = buildLanding();
  console.log(`Built sprezzo.style static landing (${Object.keys(manifest.files).length} files) -> ${distDir}`);
}
