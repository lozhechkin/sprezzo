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
  const kicker =
    localeKey === 'ru'
      ? 'SPREZZO.APP · 60 СЕК'
      : localeKey === 'de'
        ? 'SPREZZO.APP · 60 SEK.'
        : 'SPREZZO.APP · 60 SEC';
  const headline = videoLocale.scenes[0]?.onScreenText || localeCopy.hero.h1;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720" role="img" aria-label="${esc(localeCopy.video.h2)}">
  <rect width="1280" height="720" fill="#141210" />
  <line x1="80" y1="120" x2="1200" y2="120" stroke="#2e2923" stroke-width="1" />
  <line x1="80" y1="600" x2="1200" y2="600" stroke="#2e2923" stroke-width="1" />
  <text x="80" y="92" fill="#d4a43c" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16" letter-spacing="3" font-weight="600">${esc(kicker)}</text>
  <text x="1200" y="92" text-anchor="end" fill="#9e9182" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16">${esc(localeKey.toUpperCase())}</text>
  <text x="80" y="330" fill="#efe9dd" font-family="Georgia, 'Times New Roman', serif" font-size="72" font-weight="400">Sprezzo</text>
  <text x="80" y="405" fill="#cfc4b4" font-family="Georgia, 'Times New Roman', serif" font-size="32" font-weight="400">${esc(headline)}</text>
  <text x="80" y="644" fill="#9e9182" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="15">sprezzo.app</text>
</svg>
`;
}

function buildOgSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" role="img" aria-label="Sprezzo — Honest outfit feedback from one morning photo">
  <rect width="1200" height="630" fill="#f5f0e6" />
  <line x1="84" y1="112" x2="1116" y2="112" stroke="#1c1714" stroke-width="2" />
  <line x1="84" y1="528" x2="1116" y2="528" stroke="#d6cbb8" stroke-width="1" />
  <text x="84" y="86" fill="#9f6e10" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16" letter-spacing="3" font-weight="600">PRIVATE PREVIEW · BY INVITATION</text>
  <text x="84" y="254" fill="#1c1714" font-family="Georgia, 'Times New Roman', serif" font-size="78" font-weight="400">Sprezzo</text>
  <text x="84" y="332" fill="#1c1714" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="400">Four honest lines on what you are wearing.</text>
  <text x="84" y="388" fill="#4a4038" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="22">One morning mirror photo in Telegram. A wardrobe that builds itself.</text>
  <text x="84" y="570" fill="#6e6156" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18">sprezzo.app · Private Preview · MIT Open Source</text>
</svg>
`;
}

function shortHash(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex').slice(0, 8);
}

function renderHtml(copy, videoLocale, hasMp4, v) {
  const langs = [
    { code: 'en', label: 'EN', href: '/' },
    { code: 'ru', label: 'RU', href: '/ru/' },
    { code: 'de', label: 'DE', href: '/de/' },
  ];

  const switcherHtml = langs
    .map(
      (l) =>
        `<a href="${l.href}" hreflang="${l.code}"${l.code === copy.lang ? ' aria-current="page"' : ''}>${l.label}</a>`
    )
    .join('');

  const footerLangHtml = langs
    .map(
      (l) =>
        `<a href="${l.href}" hreflang="${l.code}"${l.code === copy.lang ? ' aria-current="page"' : ''}>${l.label}</a>`
    )
    .join('\n          ');

  const proofsHtml = copy.hero.proofs.map((p) => `<li>${esc(p)}</li>`).join('\n              ');

  const chatButtonsHtml = copy.chat.buttons
    .map((b) => {
      const pressed = b.confirmed ? 'true' : 'false';
      const mark = b.confirmed ? '✓' : '+';
      return `<button type="button" class="tg-btn" data-closet-chip aria-pressed="${pressed}"><span class="tg-btn-mark" aria-hidden="true">${mark}</span><span>${esc(b.label)}</span></button>`;
    })
    .join('\n                  ');

  const stepsHtml = copy.how.steps
    .map(
      (s) => `<li class="step-row">
                <span class="step-num">${esc(s.num)}</span>
                <h3>${esc(s.title)}</h3>
                <p>${esc(s.body)}</p>
              </li>`
    )
    .join('\n              ');

  const pillarsHtml = copy.privacy.pillars
    .map(
      (p) => `<article class="rule-item">
                <h3>${esc(p.title)}</h3>
                <p>${esc(p.body)}</p>
              </article>`
    )
    .join('\n              ');

  const techItemsHtml = copy.privacy.techItems
    .map((item) => `<li>${esc(item)}</li>`)
    .join('\n                ');

  const waitlistFactsHtml = copy.waitlist.facts
    .map((line) => `<p class="waitlist-fact">${esc(line)}</p>`)
    .join('\n              ');

  const posterUrl = `/assets/${videoLocale.posterFile}?v=${v.poster}`;
  const videoUrl = `/assets/videos/${videoLocale.outputFile}?v=${v.video}`;
  const vttUrl = `/assets/videos/${videoLocale.captionFile}?v=${v.vtt}`;
  const sampleUrl = `/assets/sample-outfit.png?v=${v.sample}`;

  // Only render a <video> player when an actual MP4 asset exists; never fake a player with an SVG play triangle.
  const videoStageHtml = hasMp4
    ? `<div class="video-stage">
              <video controls preload="metadata" playsinline poster="${esc(posterUrl)}">
                <source src="${esc(videoUrl)}" type="video/mp4" />
                <track kind="captions" src="${esc(vttUrl)}" srclang="${esc(copy.lang)}" label="${esc(copy.video.captionTrackLabel)}" default />
              </video>
            </div>`
    : '';

  const captionToggleHtml = hasMp4
    ? `<button type="button" class="caption-toggle mono" data-caption-toggle data-label-on="${esc(copy.video.captionsOn)}" data-label-off="${esc(copy.video.captionsOff)}" aria-pressed="true">${esc(copy.video.captionsOn)}</button>`
    : '';

  const chapterTabsHtml = copy.video.chapters
    .map(
      (ch, idx) =>
        `<button type="button" class="chapter-tab" role="tab" data-scene-tab="${esc(ch.id)}" data-chapter-seek="${ch.seconds}" aria-selected="${idx === 0 ? 'true' : 'false'}"><span class="mono chapter-time">${esc(ch.time)}</span><span>${esc(ch.label)}</span></button>`
    )
    .join('\n                ');

  const chapterPanelsHtml = copy.video.chapters
    .map(
      (ch, idx) =>
        `<div class="chapter-hint mono" role="tabpanel" data-scene-panel="${esc(ch.id)}"${idx === 0 ? '' : ' hidden'}>${esc(ch.uiHint)}</div>`
    )
    .join('\n              ');

  const transcriptRowsHtml = videoLocale.scenes
    .map(
      (sc) => `<li>
                  <span class="mono transcript-time">${esc(sc.start.slice(0, 5))}–${esc(sc.end.slice(0, 5))}</span>
                  <span class="transcript-line">${esc(sc.voiceover)}</span>
                </li>`
    )
    .join('\n                ');

  return `<!doctype html>
<html lang="${esc(copy.lang)}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(copy.title)}</title>
    <meta name="description" content="${esc(copy.description)}" />
    <link rel="canonical" href="${esc(copy.canonical)}" />
    <link rel="alternate" hreflang="en" href="https://sprezzo.app/" />
    <link rel="alternate" hreflang="ru" href="https://sprezzo.app/ru/" />
    <link rel="alternate" hreflang="de" href="https://sprezzo.app/de/" />
    <link rel="alternate" hreflang="x-default" href="https://sprezzo.app/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Sprezzo" />
    <meta property="og:locale" content="${esc(copy.ogLocale)}" />
    <meta property="og:title" content="${esc(copy.title)}" />
    <meta property="og:description" content="${esc(copy.description)}" />
    <meta property="og:url" content="${esc(copy.canonical)}" />
    <meta property="og:image" content="https://sprezzo.app/assets/og-sprezzo.svg" />
    <link rel="icon" type="image/png" href="/assets/favicon.png" />
    <link rel="stylesheet" href="/assets/styles.css?v=${esc(v.css)}" />
  </head>
  <body>
    <header class="site-header">
      <div class="wrap header-inner">
        <a class="brand" href="${esc(copy.path)}">
          <img src="/assets/logo-mark.png" alt="${esc(copy.a11y.brandLogoAlt)}" width="32" height="32" />
          <span class="brand-name">Sprezzo</span>
        </a>
        <nav class="header-nav" aria-label="${esc(copy.a11y.primaryNav)}">
          <a class="nav-link" href="#how">${esc(copy.nav.how)}</a>
          <a class="nav-link" href="#video">${esc(copy.nav.video)}</a>
          <a class="nav-link" href="#privacy">${esc(copy.nav.privacy)}</a>
          <a class="nav-link" href="#waitlist">${esc(copy.nav.waitlist)}</a>
          <div class="lang-switcher" aria-label="${esc(copy.a11y.langSwitcher)}">${switcherHtml}</div>
        </nav>
      </div>
    </header>

    <main>
      <section class="hero">
        <div class="wrap">
          <p class="hero-kicker">${esc(copy.hero.eyebrow)}</p>
          <div class="hero-grid">
            <div>
              <h1>${esc(copy.hero.h1)}</h1>
              <p class="lead">${esc(copy.hero.lead)}</p>
              <div class="cta-row">
                <a class="btn btn-primary" href="#waitlist">${esc(copy.hero.ctaPrimary)}</a>
                <a class="btn-text" href="#video">${esc(copy.hero.ctaSecondary)}</a>
              </div>
              <ul class="proof-strip">
                ${proofsHtml}
              </ul>
            </div>

            <aside class="tg-chat" aria-label="${esc(copy.a11y.telegramPreview)}">
              <div class="tg-bar">
                <span class="tg-handle mono">${esc(copy.chat.botHandle)}</span>
                <span class="tg-sub mono">${esc(copy.chat.botSubtitle)}</span>
              </div>

              <div class="tg-msg-user">
                <figure class="tg-photo-card">
                  <img src="${esc(sampleUrl)}" alt="${esc(copy.chat.photoAlt)}" width="144" height="192" class="tg-photo" />
                  <figcaption class="tg-photo-meta mono">
                    <span>${esc(copy.chat.photoCaption)}</span>
                    <span class="tg-time">${esc(copy.chat.photoTime)}</span>
                  </figcaption>
                </figure>
              </div>

              <div class="tg-msg-bot">
                <div class="tg-reply-head">
                  <span class="tg-reply-score">${esc(copy.chat.score)}</span>
                  <span class="tg-time mono">${esc(copy.chat.replyTime)}</span>
                </div>
                <dl class="tg-lines">
                  <div class="tg-line">
                    <dt>${esc(copy.chat.whatWorksLabel)}</dt>
                    <dd>${esc(copy.chat.whatWorks)}</dd>
                  </div>
                  <div class="tg-line">
                    <dt>${esc(copy.chat.constraintLabel)}</dt>
                    <dd>${esc(copy.chat.constraint)}</dd>
                  </div>
                  <div class="tg-line">
                    <dt>${esc(copy.chat.probeLabel)}</dt>
                    <dd>${esc(copy.chat.probe)}</dd>
                  </div>
                </dl>
                <p class="tg-confirm-hint">${esc(copy.chat.confirmHint)}</p>
                <div class="tg-buttons">
                  ${chatButtonsHtml}
                </div>
              </div>
            </aside>
          </div>
        </div>
      </section>

      <section class="section" id="how">
        <div class="wrap editorial-grid">
          <div class="section-aside">
            <p class="section-kicker">${esc(copy.how.kicker)}</p>
          </div>
          <div>
            <div class="section-intro">
              <h2>${esc(copy.how.h2)}</h2>
              <p class="section-sub">${esc(copy.how.sub)}</p>
            </div>
            <ol class="step-list">
              ${stepsHtml}
            </ol>
          </div>
        </div>
      </section>

      <section class="section" id="video">
        <div class="wrap editorial-grid">
          <div class="section-aside">
            <p class="section-kicker">${esc(copy.video.kicker)}</p>
          </div>
          <div data-video-slot="${esc(copy.lang)}" data-video-src="${esc(videoUrl)}" data-vtt-src="${esc(vttUrl)}">
            <div class="section-intro">
              <h2>${esc(copy.video.h2)}</h2>
              <p class="section-sub">${esc(copy.video.sub)}</p>
            </div>
            ${videoStageHtml}
            <div class="script-bar">
              <span class="mono">${esc(hasMp4 ? copy.video.statusMp4Ready : copy.video.statusStoryboard)}</span>
              <div class="script-bar-actions">
                ${captionToggleHtml}
              </div>
            </div>
            <div class="chapter-tabs" role="tablist" aria-label="${esc(copy.a11y.demoChapters)}">
              ${chapterTabsHtml}
            </div>
            ${chapterPanelsHtml}
            <details class="transcript-details">
              <summary>${esc(copy.video.transcriptSummary)}</summary>
              <ol class="transcript-list">
                ${transcriptRowsHtml}
              </ol>
              <p class="transcript-download">
                <a class="mono" href="${esc(vttUrl)}">${esc(copy.video.downloadCaptions)}</a>
              </p>
            </details>
          </div>
        </div>
      </section>

      <section class="section" id="privacy">
        <div class="wrap editorial-grid">
          <div class="section-aside">
            <p class="section-kicker">${esc(copy.privacy.kicker)}</p>
          </div>
          <div>
            <div class="section-intro">
              <h2>${esc(copy.privacy.h2)}</h2>
              <p class="section-sub">${esc(copy.privacy.sub)}</p>
            </div>
            <div class="rule-grid-3">
              ${pillarsHtml}
            </div>
            <details class="tech-details">
              <summary>${esc(copy.privacy.techSummary)}</summary>
              <ul class="tech-list">
                ${techItemsHtml}
              </ul>
              <p class="tech-link">
                <a href="https://github.com/lozhechkin/sprezzo" rel="noopener noreferrer">${esc(copy.privacy.techGithubLabel)}</a>
              </p>
            </details>
          </div>
        </div>
      </section>

      <section class="section" id="waitlist">
        <div class="wrap editorial-grid">
          <div class="section-aside">
            <p class="section-kicker">${esc(copy.waitlist.kicker)}</p>
          </div>
          <div>
            <div class="section-intro waitlist-intro">
              <h2>${esc(copy.waitlist.h2)}</h2>
              <div class="waitlist-facts">
                ${waitlistFactsHtml}
              </div>
            </div>
            <form
              class="waitlist-form"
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
              <div class="form-row">
                <div class="field">
                  <label for="wl-email">${esc(copy.waitlist.emailLabel)}</label>
                  <input id="wl-email" name="email" type="email" autocomplete="email" required placeholder="${esc(copy.waitlist.emailPlaceholder)}" />
                </div>
                <div class="field">
                  <label for="wl-ref">${esc(copy.waitlist.noteLabel)}</label>
                  <input id="wl-ref" name="referralSource" type="text" maxlength="120" placeholder="${esc(copy.waitlist.notePlaceholder)}" />
                </div>
                <div class="form-submit">
                  <button type="submit" class="btn btn-primary">${esc(copy.waitlist.submitBtn)}</button>
                </div>
              </div>
              <div class="hp-field" aria-hidden="true" inert>
                <input name="website" type="text" tabindex="-1" autocomplete="off" aria-hidden="true" />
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
        <span class="mono">${esc(copy.footer.tagline)}</span>
        <div class="footer-links">
          <a href="https://github.com/lozhechkin/sprezzo" rel="noopener noreferrer">${esc(copy.footer.github)}</a>
          <span>${esc(copy.footer.legal)}</span>
          <span class="footer-langs" aria-label="${esc(copy.a11y.langSwitcher)}">
            ${footerLangHtml}
          </span>
        </div>
      </div>
    </footer>

    <script src="/assets/app.js?v=${esc(v.js)}" defer></script>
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
  for (const name of ['styles.css', 'app.js', 'brand-mark.svg', 'logo-mark.png', 'favicon.png', 'sample-outfit.png']) {
    copyFileSync(join(srcDir, 'assets', name), join(distDir, 'assets', name));
  }
  writeFileSync(join(distDir, 'assets', 'og-sprezzo.svg'), buildOgSvg(), 'utf-8');

  const cssVer = shortHash(join(distDir, 'assets', 'styles.css'));
  const jsVer = shortHash(join(distDir, 'assets', 'app.js'));
  const sampleVer = shortHash(join(distDir, 'assets', 'sample-outfit.png'));

  // Generate localized WebVTT caption tracks, poster SVGs, copy any rendered MP4s, and emit HTML pages
  for (const localeKey of ['en', 'ru', 'de']) {
    const copy = locales[localeKey];
    const videoLocale = videoSpec.locales[localeKey];

    const distVtt = join(distDir, 'assets', 'videos', videoLocale.captionFile);
    writeFileSync(distVtt, buildWebVtt(videoLocale.scenes), 'utf-8');

    const distPoster = join(distDir, 'assets', videoLocale.posterFile);
    writeFileSync(distPoster, buildPosterSvg(localeKey, copy, videoLocale), 'utf-8');

    const srcMp4 = join(srcDir, 'assets', 'videos', videoLocale.outputFile);
    const distMp4 = join(distDir, 'assets', 'videos', videoLocale.outputFile);
    const hasMp4 = existsSync(srcMp4);
    if (hasMp4) {
      copyFileSync(srcMp4, distMp4);
    }

    const html = renderHtml(copy, videoLocale, hasMp4, {
      css: cssVer,
      js: jsVer,
      sample: sampleVer,
      poster: shortHash(distPoster),
      vtt: shortHash(distVtt),
      video: hasMp4 ? shortHash(distMp4) : 'none',
    });
    const targetPath = localeKey === 'en' ? join(distDir, 'index.html') : join(distDir, localeKey, 'index.html');
    writeFileSync(targetPath, html, 'utf-8');
  }

  // Emit reproducible SHA-256 build manifest
  const builtFiles = collectFiles(distDir).sort();
  const manifest = {
    site: 'sprezzo.app',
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
  console.log(`Built sprezzo.app editorial landing (${Object.keys(manifest.files).length} files) -> ${distDir}`);
}
