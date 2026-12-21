import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const srcDir = join(rootDir, 'src');
const videoDir = join(rootDir, 'video');
const distDir = join(rootDir, 'dist');

const TELEGRAM_BOT_URL = 'https://t.me/SprezzoBot';

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseVttSeconds(ts) {
  const [mm, ss] = String(ts).split(':');
  return Number(mm) * 60 + Number(ss);
}

function formatVttSeconds(totalSec) {
  const clamped = Math.max(0, totalSec);
  const mm = Math.floor(clamped / 60);
  const ss = clamped - mm * 60;
  return `${String(mm).padStart(2, '0')}:${ss.toFixed(3).padStart(6, '0')}`;
}

/**
 * Emit non-overlapping WebVTT cues with a 0.40s safety gap between consecutive scenes
 * so jumping between chapters never renders two overlapping captions simultaneously.
 */
function buildWebVtt(scenes) {
  const lines = ['WEBVTT', ''];
  for (let i = 0; i < scenes.length; i += 1) {
    const s = scenes[i];
    const rawStart = parseVttSeconds(s.start);
    const rawEnd = parseVttSeconds(s.end);
    const safeStart = rawStart + (i === 0 ? 0.2 : 0.15);
    const safeEnd = Math.max(safeStart + 0.5, rawEnd - 0.25);
    lines.push(`${s.id}`);
    lines.push(`${formatVttSeconds(safeStart)} --> ${formatVttSeconds(safeEnd)}`);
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630" role="img" aria-label="Sprezzo — You probably already own a better outfit">
  <rect width="1200" height="630" fill="#f5f0e6" />
  <line x1="84" y1="112" x2="1116" y2="112" stroke="#1c1714" stroke-width="2" />
  <line x1="84" y1="528" x2="1116" y2="528" stroke="#d6cbb8" stroke-width="1" />
  <text x="84" y="86" fill="#9f6e10" font-family="Georgia, 'Times New Roman', serif" font-size="20">Early access · Free in Telegram</text>
  <text x="84" y="254" fill="#1c1714" font-family="Georgia, 'Times New Roman', serif" font-size="78" font-weight="400">Sprezzo</text>
  <text x="84" y="332" fill="#1c1714" font-family="Georgia, 'Times New Roman', serif" font-size="36" font-weight="400">You probably already own a better outfit.</text>
  <text x="84" y="392" fill="#4a4038" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="22">Send a mirror photo in Telegram. Get one concrete change today while Sprezzo learns your wardrobe.</text>
  <text x="84" y="570" fill="#594e44" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="18">sprezzo.app · Faceless mirror photos work · No shopping links</text>
</svg>
`;
}

function shortHash(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex').slice(0, 8);
}

function buildStructuredData(copy, videoLocale, ogImageUrl, posterPngUrl, videoUrl) {
  const graph = [
    {
      '@type': 'SoftwareApplication',
      '@id': `${copy.canonical}#app`,
      name: 'Sprezzo',
      url: copy.canonical,
      applicationCategory: 'LifestyleApplication',
      operatingSystem: 'Telegram, Web',
      inLanguage: copy.lang,
      description: copy.description,
      image: ogImageUrl,
      installUrl: TELEGRAM_BOT_URL,
      sameAs: [TELEGRAM_BOT_URL, 'https://github.com/lozhechkin/sprezzo'],
      isAccessibleForFree: true,
      license: 'https://opensource.org/license/mit',
      author: {
        '@type': 'Person',
        name: 'Alexander Lozhechkin',
      },
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
        availability: 'https://schema.org/PreOrder',
        url: `${copy.canonical}#waitlist`,
        description: copy.seo.offerDescription,
      },
    },
    {
      '@type': 'VideoObject',
      '@id': `${copy.canonical}#demo-video`,
      name: `${copy.title} — ${copy.video.h2}`,
      description: copy.video.sub,
      thumbnailUrl: [posterPngUrl, ogImageUrl],
      uploadDate: '2026-12-21T00:00:00Z',
      duration: 'PT1M',
      contentUrl: `https://sprezzo.app${videoUrl}`,
      embedUrl: `${copy.canonical}#video`,
      inLanguage: copy.lang,
      isFamilyFriendly: true,
    },
    {
      '@type': 'FAQPage',
      '@id': `${copy.canonical}#privacy-faq`,
      inLanguage: copy.lang,
      mainEntity: copy.privacy.faq.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a,
        },
      })),
    },
  ];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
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

  // Interactive Before / After scenario tabs & panels
  const exampleTabsHtml = copy.demo.scenarios
    .map(
      (sc, idx) =>
        `<button type="button" class="example-tab" role="tab" data-example-tab="${esc(sc.id)}" aria-selected="${idx === 0 ? 'true' : 'false'}">${esc(sc.tab)}</button>`
    )
    .join('\n                ');

  const examplePanelsHtml = copy.demo.scenarios
    .map((sc, idx) => {
      const beforeSrc = `/assets/examples/${sc.beforeImg}?v=${v.examples[sc.beforeImg]}`;
      const afterSrc = `/assets/examples/${sc.afterImg}?v=${v.examples[sc.afterImg]}`;
      const itemsHtml = sc.items
        .map((item) => {
          const pressed = item.confirmed ? 'true' : 'false';
          const mark = item.confirmed ? '✓' : '+';
          return `<button type="button" class="tg-btn" data-closet-chip aria-pressed="${pressed}"><span class="tg-btn-mark" aria-hidden="true">${mark}</span><span>${esc(item.label)}</span></button>`;
        })
        .join('\n                    ');

      return `<div class="ba-panel" role="tabpanel" data-example-panel="${esc(sc.id)}" data-ba-state="compare"${idx === 0 ? '' : ' hidden'}>
                <div class="ba-photos">
                  <figure class="ba-shot ba-shot-before" data-ba-pick="before">
                    <div class="ba-shot-head">
                      <span class="ba-tag">${esc(copy.demo.beforeLabel)}</span>
                      <span class="ba-score mono">${esc(sc.beforeScore)}</span>
                    </div>
                    <img src="${esc(beforeSrc)}" alt="${esc(sc.beforeAlt)}" width="300" height="400" loading="${idx === 0 ? 'eager' : 'lazy'}" decoding="async"${idx === 0 ? ' fetchpriority="high"' : ''} />
                  </figure>
                  <figure class="ba-shot ba-shot-after" data-ba-pick="after">
                    <div class="ba-shot-head">
                      <span class="ba-tag ba-tag-after">${esc(copy.demo.afterLabel)}</span>
                      <span class="ba-score ba-score-after mono">${esc(sc.afterScore)}</span>
                    </div>
                    <img src="${esc(afterSrc)}" alt="${esc(sc.afterAlt)}" width="300" height="400" loading="${idx === 0 ? 'eager' : 'lazy'}" decoding="async"${idx === 0 ? ' fetchpriority="high"' : ''} />
                  </figure>
                </div>

                <div class="tg-msg-bot">
                  <div class="tg-reply-head">
                    <span class="tg-memory">${esc(sc.memoryTag)}</span>
                    <button type="button" class="ba-toggle-btn" data-ba-toggle data-label-apply="${esc(copy.demo.applyBtn)}" data-label-reset="${esc(copy.demo.resetBtn)}" aria-pressed="false">${esc(copy.demo.applyBtn)}</button>
                  </div>
                  <p class="tg-advice">${esc(sc.advice)}</p>
                  <p class="tg-after-note">${esc(sc.afterSummary)}</p>
                  <p class="tg-confirm-hint">${esc(copy.demo.confirmHint)}</p>
                  <div class="tg-buttons">
                    ${itemsHtml}
                  </div>
                </div>
              </div>`;
    })
    .join('\n              ');

  const evolutionHtml = copy.evolution.stages
    .map(
      (st) => `<article class="stage-item">
                <p class="stage-time">${esc(st.time)}</p>
                <h3>${esc(st.title)}</h3>
                <p>${esc(st.body)}</p>
              </article>`
    )
    .join('\n              ');

  const scenariosHtml = copy.scenarios.items
    .map(
      (item) => `<article class="scenario-item">
                <h3>${esc(item.title)}</h3>
                <p>${esc(item.body)}</p>
              </article>`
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

  const faqHtml = copy.privacy.faq
    .map(
      (item) => `<div class="faq-row">
                <dt>${esc(item.q)}</dt>
                <dd>${esc(item.a)}</dd>
              </div>`
    )
    .join('\n              ');

  const techItemsHtml = copy.privacy.techItems
    .map((item) => `<li>${esc(item)}</li>`)
    .join('\n                ');

  const founderParasHtml = copy.founder.body.map((p) => `<p>${esc(p)}</p>`).join('\n              ');

  const waitlistFactsHtml = copy.waitlist.facts
    .map((line) => `<p class="waitlist-fact">${esc(line)}</p>`)
    .join('\n              ');

  const posterPngUrl = `/assets/video-poster-${copy.lang}.png?v=${v.posterPng}`;
  const posterPngAbs = `https://sprezzo.app${posterPngUrl}`;
  const ogImageUrl = `https://sprezzo.app/assets/og-sprezzo-${copy.lang}.png?v=${v.ogPng}`;
  const videoUrl = `/assets/videos/${videoLocale.outputFile}?v=${v.video}`;
  const vttUrl = `/assets/videos/${videoLocale.captionFile}?v=${v.vtt}`;
  const altOgLocales = ['en_US', 'ru_RU', 'de_DE']
    .filter((loc) => loc !== copy.ogLocale)
    .map((loc) => `    <meta property="og:locale:alternate" content="${loc}" />`)
    .join('\n');
  const structuredDataJson = buildStructuredData(copy, videoLocale, ogImageUrl, posterPngAbs, videoUrl);

  const videoStageHtml = hasMp4
    ? `<div class="video-stage">
              <video controls preload="metadata" playsinline width="1280" height="720" poster="${esc(posterPngUrl)}" aria-label="${esc(copy.seo.videoAriaLabel)}">
                <source src="${esc(videoUrl)}" type="video/mp4" />
                <track kind="captions" src="${esc(vttUrl)}" srclang="${esc(copy.lang)}" label="${esc(copy.video.captionTrackLabel)}" default />
              </video>
            </div>`
    : '';

  const captionToggleHtml = hasMp4
    ? `<button type="button" class="caption-toggle" data-caption-toggle data-label-on="${esc(copy.video.captionsOn)}" data-label-off="${esc(copy.video.captionsOff)}" aria-pressed="true">${esc(copy.video.captionsOn)}</button>`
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
        `<div class="chapter-hint" role="tabpanel" data-scene-panel="${esc(ch.id)}"${idx === 0 ? '' : ' hidden'}>${esc(ch.uiHint)}</div>`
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
    <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />
    <link rel="canonical" href="${esc(copy.canonical)}" />
    <link rel="alternate" hreflang="en" href="https://sprezzo.app/" />
    <link rel="alternate" hreflang="ru" href="https://sprezzo.app/ru/" />
    <link rel="alternate" hreflang="de" href="https://sprezzo.app/de/" />
    <link rel="alternate" hreflang="x-default" href="https://sprezzo.app/" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Sprezzo" />
    <meta property="og:locale" content="${esc(copy.ogLocale)}" />
${altOgLocales}
    <meta property="og:title" content="${esc(copy.title)}" />
    <meta property="og:description" content="${esc(copy.description)}" />
    <meta property="og:url" content="${esc(copy.canonical)}" />
    <meta property="og:image" content="${esc(ogImageUrl)}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${esc(copy.seo.ogImageAlt)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(copy.title)}" />
    <meta name="twitter:description" content="${esc(copy.description)}" />
    <meta name="twitter:image" content="${esc(ogImageUrl)}" />
    <meta name="twitter:image:alt" content="${esc(copy.seo.ogImageAlt)}" />
    <link rel="icon" type="image/png" href="/assets/favicon.png" />
    <link rel="stylesheet" href="/assets/styles.css?v=${esc(v.css)}" />
    <script type="application/ld+json">${structuredDataJson}</script>
  </head>
  <body>
    <header class="site-header">
      <div class="wrap header-inner">
        <a class="brand" href="${esc(copy.path)}">
          <img src="/assets/logo-mark.png" alt="${esc(copy.a11y.brandLogoAlt)}" width="32" height="32" />
          <span class="brand-name">Sprezzo</span>
        </a>
        <nav class="header-nav" aria-label="${esc(copy.a11y.primaryNav)}">
          <a class="nav-link" href="#evolution">${esc(copy.nav.evolution)}</a>
          <a class="nav-link" href="#scenarios">${esc(copy.nav.scenarios)}</a>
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
          <div class="hero-grid">
            <div class="hero-copy">
              <p class="hero-kicker">${esc(copy.hero.eyebrow)}</p>
              <h1>${esc(copy.hero.h1)}</h1>
              <p class="lead">${esc(copy.hero.lead)}</p>
              <div class="cta-row">
                <a class="btn btn-primary" href="#waitlist">${esc(copy.hero.ctaPrimary)}</a>
                <a class="btn-text" href="#try-demo">${esc(copy.hero.ctaSecondary)}</a>
              </div>
              <ul class="proof-strip">
                ${proofsHtml}
              </ul>
            </div>

            <aside class="ba-studio" id="try-demo" aria-label="${esc(copy.a11y.telegramPreview)}">
              <div class="ba-studio-bar">
                <div class="example-tabs" role="tablist" aria-label="${esc(copy.a11y.exampleTabs)}">
                  ${exampleTabsHtml}
                </div>
              </div>
              ${examplePanelsHtml}
            </aside>
          </div>
        </div>
      </section>

      <section class="section" id="evolution">
        <div class="wrap editorial-grid">
          <div class="section-aside">
            <p class="section-kicker">${esc(copy.evolution.kicker)}</p>
          </div>
          <div>
            <div class="section-intro">
              <h2>${esc(copy.evolution.h2)}</h2>
              <p class="section-sub">${esc(copy.evolution.sub)}</p>
            </div>
            <div class="stage-grid">
              ${evolutionHtml}
            </div>
          </div>
        </div>
      </section>

      <section class="section" id="scenarios">
        <div class="wrap editorial-grid">
          <div class="section-aside">
            <p class="section-kicker">${esc(copy.scenarios.kicker)}</p>
          </div>
          <div>
            <div class="section-intro">
              <h2>${esc(copy.scenarios.h2)}</h2>
            </div>
            <div class="scenario-grid">
              ${scenariosHtml}
            </div>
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
              <span>${esc(hasMp4 ? copy.video.statusMp4Ready : copy.video.statusStoryboard)}</span>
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
                <a href="${esc(vttUrl)}">${esc(copy.video.downloadCaptions)}</a>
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
            <dl class="faq-list">
              ${faqHtml}
            </dl>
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

      <section class="section" id="founder">
        <div class="wrap editorial-grid">
          <div class="section-aside">
            <p class="section-kicker">${esc(copy.founder.kicker)}</p>
          </div>
          <div class="founder-note">
            <h2>${esc(copy.founder.h2)}</h2>
            <div class="founder-body">
              ${founderParasHtml}
            </div>
            <p class="founder-sig">${esc(copy.founder.signature)}</p>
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
                <p class="waitlist-fact">${esc(copy.waitlist.alreadyHaveCodeBefore)}<a href="${TELEGRAM_BOT_URL}" target="_blank" rel="noopener noreferrer">${esc(copy.waitlist.alreadyHaveCodeLink)}</a>${esc(copy.waitlist.alreadyHaveCodeAfter)}</p>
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
        <span>${esc(copy.footer.tagline)}</span>
        <div class="footer-links">
          <a href="${TELEGRAM_BOT_URL}" target="_blank" rel="noopener noreferrer">${esc(copy.footer.botLink)}</a>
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
  mkdirSync(join(distDir, 'assets', 'examples'), { recursive: true });
  mkdirSync(join(distDir, 'ru'), { recursive: true });
  mkdirSync(join(distDir, 'de'), { recursive: true });

  // Copy static root files (_headers, robots.txt, sitemap.xml) & assets
  for (const name of ['_headers', 'robots.txt', 'sitemap.xml']) {
    copyFileSync(join(srcDir, name), join(distDir, name));
  }
  for (const name of [
    'styles.css',
    'app.js',
    'brand-mark.svg',
    'logo-mark.png',
    'favicon.png',
    'sample-outfit.png',
    'og-sprezzo-en.png',
    'og-sprezzo-ru.png',
    'og-sprezzo-de.png',
    'video-poster-en.png',
    'video-poster-ru.png',
    'video-poster-de.png',
  ]) {
    copyFileSync(join(srcDir, 'assets', name), join(distDir, 'assets', name));
  }

  // Copy real-looking Before / After mirror selfie examples & compute content hashes
  const exampleVersions = {};
  const examplesSrcDir = join(srcDir, 'assets', 'examples');
  for (const name of readdirSync(examplesSrcDir).sort()) {
    const srcPath = join(examplesSrcDir, name);
    const dstPath = join(distDir, 'assets', 'examples', name);
    copyFileSync(srcPath, dstPath);
    exampleVersions[name] = shortHash(dstPath);
  }

  writeFileSync(join(distDir, 'assets', 'og-sprezzo.svg'), buildOgSvg(), 'utf-8');

  const cssVer = shortHash(join(distDir, 'assets', 'styles.css'));
  const jsVer = shortHash(join(distDir, 'assets', 'app.js'));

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
      examples: exampleVersions,
      poster: shortHash(distPoster),
      posterPng: shortHash(join(distDir, 'assets', `video-poster-${localeKey}.png`)),
      ogPng: shortHash(join(distDir, 'assets', `og-sprezzo-${localeKey}.png`)),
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
