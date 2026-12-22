import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SqlDatabase, SqlStatement } from '@sprezzo/domain';
import { handleWaitlistRequest } from '../apps/landing/functions/api/waitlist.js';
import { buildLanding } from '../apps/landing/scripts/build.mjs';

function createWaitlistD1(): SqlDatabase {
  const sqlite = new DatabaseSync(':memory:');
  const sql = readFileSync(resolve(process.cwd(), 'apps/landing/migrations/0001_waitlist.sql'), 'utf-8');
  sqlite.exec(sql);

  return {
    prepare(query: string): SqlStatement {
      let bound: unknown[] = [];
      const stmt: SqlStatement = {
        bind(...values: unknown[]) {
          bound = values;
          return stmt;
        },
        async first<T = Record<string, unknown>>(): Promise<T | null> {
          const row = sqlite.prepare(query).get(...(bound as never[]));
          return (row as T | undefined) ?? null;
        },
        async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
          const rows = sqlite.prepare(query).all(...(bound as never[]));
          return { results: rows as T[] };
        },
        async run(): Promise<{ success: boolean }> {
          const res = sqlite.prepare(query).run(...(bound as never[])) as { changes?: number | bigint };
          return { success: true, meta: { changes: Number(res?.changes ?? 0) } } as { success: boolean };
        },
      };
      return stmt;
    },
  };
}

describe('Promo Landing (sprezzo.app · EN / RU / DE), Strict CSP, Video Spec & Isolated Waitlist Function', () => {
  it('builds multilingual static site with hreflang/x-default, compact switcher, strict CSP _headers, SEO files, and WebVTT captions', () => {
    const manifest = buildLanding();
    const distRoot = resolve(process.cwd(), 'apps/landing/dist');

    // Verify key static files exist in manifest
    const expectedFiles = [
      'index.html',
      'ru/index.html',
      'de/index.html',
      '_headers',
      'robots.txt',
      'sitemap.xml',
      'assets/styles.css',
      'assets/app.js',
      'assets/brand-mark.svg',
      'assets/logo-mark.png',
      'assets/favicon.png',
      'assets/examples/office-before.jpg',
      'assets/examples/office-after.jpg',
      'assets/examples/weekend-before.jpg',
      'assets/examples/weekend-after.jpg',
      'assets/examples/dinner-before.jpg',
      'assets/examples/dinner-after.jpg',
      'assets/og-sprezzo.svg',
      'assets/og-sprezzo-en.png',
      'assets/og-sprezzo-ru.png',
      'assets/og-sprezzo-de.png',
      'assets/video-poster-en.png',
      'assets/video-poster-ru.png',
      'assets/video-poster-de.png',
      'assets/video-poster-en.svg',
      'assets/video-poster-ru.svg',
      'assets/video-poster-de.svg',
      'assets/videos/sprezzo-promo-en.vtt',
      'assets/videos/sprezzo-promo-ru.vtt',
      'assets/videos/sprezzo-promo-de.vtt',
      'assets/videos/sprezzo-promo-en.mp4',
      'assets/videos/sprezzo-promo-ru.mp4',
      'assets/videos/sprezzo-promo-de.mp4',
    ];
    for (const rel of expectedFiles) {
      expect(manifest.files[rel]).toBeDefined();
      expect(existsSync(resolve(distRoot, rel))).toBe(true);
    }

    // Verify all 3 localized HTML pages
    const pageSpecs = [
      { lang: 'en', ogLocale: 'en_US', rel: 'index.html', canonical: 'https://sprezzo.app/' },
      { lang: 'ru', ogLocale: 'ru_RU', rel: 'ru/index.html', canonical: 'https://sprezzo.app/ru/' },
      { lang: 'de', ogLocale: 'de_DE', rel: 'de/index.html', canonical: 'https://sprezzo.app/de/' },
    ];

    for (const spec of pageSpecs) {
      const html = readFileSync(resolve(distRoot, spec.rel), 'utf-8');
      expect(html).toContain(`<html lang="${spec.lang}">`);
      expect(html).toContain('<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />');
      expect(html).not.toMatch(/noindex/i);
      expect(html).toContain(`<meta property="og:locale" content="${spec.ogLocale}" />`);
      expect(html).toContain('<meta property="og:locale:alternate"');
      expect(html).toContain(`<link rel="canonical" href="${spec.canonical}" />`);
      expect(html).toContain('<link rel="alternate" hreflang="en" href="https://sprezzo.app/" />');
      expect(html).toContain('<link rel="alternate" hreflang="ru" href="https://sprezzo.app/ru/" />');
      expect(html).toContain('<link rel="alternate" hreflang="de" href="https://sprezzo.app/de/" />');
      expect(html).toContain('<link rel="alternate" hreflang="x-default" href="https://sprezzo.app/" />');

      // SEO title (<= 60 chars) & meta description (<= 155 chars)
      const titleMatch = html.match(/<title>([^<]+)<\/title>/);
      expect(titleMatch).not.toBeNull();
      expect(titleMatch![1]!.length).toBeGreaterThanOrEqual(20);
      expect(titleMatch![1]!.length).toBeLessThanOrEqual(60);

      const descMatch = html.match(/<meta name="description" content="([^"]+)" \/>/);
      expect(descMatch).not.toBeNull();
      expect(descMatch![1]!.length).toBeGreaterThanOrEqual(80);
      expect(descMatch![1]!.length).toBeLessThanOrEqual(155);

      // Raster PNG Open Graph + Twitter Card summary_large_image
      expect(html).toMatch(new RegExp(`<meta property="og:image" content="https://sprezzo\\.app/assets/og-sprezzo-${spec.lang}\\.png\\?v=[0-9a-f]{8}" />`));
      expect(html).toContain('<meta property="og:image:type" content="image/png" />');
      expect(html).toContain('<meta property="og:image:width" content="1200" />');
      expect(html).toContain('<meta property="og:image:height" content="630" />');
      expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
      expect(html).toMatch(new RegExp(`<meta name="twitter:image" content="https://sprezzo\\.app/assets/og-sprezzo-${spec.lang}\\.png\\?v=[0-9a-f]{8}" />`));

      // Valid JSON-LD structured data: SoftwareApplication + VideoObject + FAQPage
      const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      expect(ldMatch).not.toBeNull();
      const ldJson = JSON.parse(ldMatch![1]!) as { '@context': string; '@graph': Array<Record<string, unknown>> };
      expect(ldJson['@context']).toBe('https://schema.org');
      const appNode = ldJson['@graph'].find((n) => n['@type'] === 'SoftwareApplication');
      expect(appNode).toBeDefined();
      expect(appNode?.name).toBe('Sprezzo');
      expect(appNode?.installUrl).toBe('https://t.me/SprezzoBot');
      expect((appNode?.offers as { price?: string })?.price).toBe('0');
      const videoNode = ldJson['@graph'].find((n) => n['@type'] === 'VideoObject');
      expect(videoNode).toBeDefined();
      expect(videoNode?.duration).toBe('PT1M');
      expect(String((videoNode?.thumbnailUrl as string[])?.[0])).toMatch(/video-poster-(en|ru|de)\.png\?v=[0-9a-f]{8}$/);
      const faqNode = ldJson['@graph'].find((n) => n['@type'] === 'FAQPage');
      expect((faqNode?.mainEntity as unknown[])?.length).toBe(5);

      // Semantic heading hierarchy: exactly one <h1>, zero skipped heading levels
      const headings = [...html.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
      expect(headings.filter((h) => h === 1).length).toBe(1);
      expect(headings[0]).toBe(1);
      for (let i = 1; i < headings.length; i += 1) {
        expect(headings[i]!).toBeLessThanOrEqual(headings[i - 1]! + 1);
      }

      // Every <img> has a non-empty alt attribute; <video> has width/height & aria-label
      const imgTags = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
      expect(imgTags.length).toBeGreaterThanOrEqual(7);
      for (const tag of imgTags) {
        expect(tag).toMatch(/\balt="[^"]+"/);
      }
      expect(html).toMatch(/<video\b[^>]*width="1280"[^>]*height="720"[^>]*aria-label="[^"]+"/);
      expect(html).toContain('class="ba-studio"');
      expect(html).toContain('data-example-tab="office"');
      expect(html).toContain('data-example-tab="weekend"');
      expect(html).toContain('data-example-tab="dinner"');
      expect(html).toContain('data-ba-toggle');
      expect(html).toContain('data-closet-chip');
      expect(html).toMatch(/\/assets\/examples\/office-before\.jpg\?v=[0-9a-f]{8}/);
      expect(html).toMatch(/\/assets\/examples\/office-after\.jpg\?v=[0-9a-f]{8}/);
      expect(html).toContain('href="https://t.me/SprezzoBot"');
      expect(html).toContain('id="evolution"');
      expect(html).toContain('id="scenarios"');
      expect(html).toContain('id="founder"');
      expect(html).toContain(`data-video-slot="${spec.lang}"`);
      expect(html).toMatch(
        new RegExp(`<source src="/assets/videos/sprezzo-promo-${spec.lang}\\.mp4\\?v=[0-9a-f]{8}" type="video/mp4" />`)
      );
      expect(html).toContain('data-caption-toggle');
      expect(html).toContain('data-chapter-seek="34"');
      expect(html).toContain(`data-waitlist-form`);
      expect(html).toContain(`data-locale="${spec.lang}"`);

      // Accessibility: honeypot must be inert, aria-hidden, non-focusable, and expose no visible "Website" label
      expect(html).toContain('<div class="hp-field" aria-hidden="true" inert>');
      expect(html).toContain('<input name="website" type="text" tabindex="-1" autocomplete="off" aria-hidden="true" />');
      expect(html).not.toContain('>Website<');

      // No English aria-labels leaking onto RU/DE pages
      if (spec.lang !== 'en') {
        expect(html).not.toContain('aria-label="Primary');
        expect(html).not.toContain('aria-label="Language');
        expect(html).not.toContain('aria-label="Walkthrough');
      }

      // Strict CSP hygiene: ZERO executable inline scripts (only JSON-LD data block allowed) and ZERO inline style attributes
      const scriptOpenTags = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
      for (const tag of scriptOpenTags) {
        const isExternal = /\bsrc="/i.test(tag);
        const isJsonLd = /\btype="application\/ld\+json"/i.test(tag);
        expect(isExternal || isJsonLd).toBe(true);
      }
      expect(html).not.toMatch(/\sstyle="/i);

      // Public boundary hygiene: zero local filesystem paths, personal emails, or secret-like tokens
      expect(html).not.toMatch(/\/home\/|\/Users\/|@gmail\.com|sk-[A-Za-z0-9]{10,}|AIza[A-Za-z0-9_-]{10,}/i);

      // LDS v1 editorial copy hygiene: no internal engineering jargon, garment IDs, or exposed director notes
      expect(html).not.toMatch(/FinOps|Progressive Disclosure|tenant_id|Circuit Breaker|HMAC-signed|Shot direction/i);
      expect(html).not.toMatch(/JCKT-001|PANT-001|SHOE-001|KNIT-002/);

      // Main copy (outside collapsed <details>) stays free of engineering jargon and cross-language noise
      const mainMatch = html.match(/<main[\s\S]*?<\/main>/i);
      expect(mainMatch).not.toBeNull();
      const mainHtml = mainMatch![0];
      const mainWithoutDetails = mainHtml.replace(/<details[\s\S]*?<\/details>/gi, '');
      expect(mainWithoutDetails).not.toMatch(
        /deterministically|signed links|подписанным ссылкам|signierte Links|WebVTT|separate waitlist table|отдельной таблице|\bledger\b|Cloudflare/i
      );
      expect(mainHtml).not.toMatch(
        /English,\s*Russian|Englisch\s+und\s+Russisch|на\s+русском,\s*английском|EN\s*\/\s*RU\s*\/\s*DE/i
      );

      // Main Privacy section keeps exactly 3 clear human promises, 5 straight FAQ rows & collapsed Technical details
      const privacyMatch = mainHtml.match(/<section class="section" id="privacy"[\s\S]*?<\/section>/i);
      expect(privacyMatch).not.toBeNull();
      expect((privacyMatch![0].match(/class="rule-item"/g) ?? []).length).toBe(3);
      expect((privacyMatch![0].match(/class="faq-row"/g) ?? []).length).toBe(5);
      expect(privacyMatch![0]).toContain('class="tech-details"');

      // Scenarios & evolution stay free of bot slash-command syntax (/outfit, /capsule, /digest)
      const scenariosMatch = mainHtml.match(/<section class="section" id="scenarios"[\s\S]*?<\/section>/i);
      expect(scenariosMatch).not.toBeNull();
      expect(scenariosMatch![0]).not.toMatch(/\/outfit|\/capsule|\/digest/);
    }

    // LDS v1 Anti-Slop CSS guardrails: no gradients, blur, drop shadows, or pill eyebrow badges
    const css = readFileSync(resolve(distRoot, 'assets/styles.css'), 'utf-8');
    expect(css).not.toMatch(/backdrop-filter|linear-gradient|radial-gradient|box-shadow|border-radius:\s*999px/i);

    // Verify strict CSP & security headers in _headers
    const headers = readFileSync(resolve(distRoot, '_headers'), 'utf-8');
    expect(headers).toContain("Content-Security-Policy: default-src 'self'");
    expect(headers).toContain("script-src 'self'");
    expect(headers).toContain("object-src 'none'");
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('X-Frame-Options: DENY');

    // Verify robots.txt & sitemap.xml
    const robots = readFileSync(resolve(distRoot, 'robots.txt'), 'utf-8');
    expect(robots).toContain('User-agent: Googlebot');
    expect(robots).toContain('User-agent: Google-Extended');
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    expect(robots).toContain('Allow: /ru/');
    expect(robots).toContain('Allow: /de/');
    expect(robots).not.toMatch(/Disallow:/i);
    expect(robots).toContain('Sitemap: https://sprezzo.app/sitemap.xml');

    const sitemap = readFileSync(resolve(distRoot, 'sitemap.xml'), 'utf-8');
    expect(sitemap).toContain('https://sprezzo.app/');
    expect(sitemap).toContain('https://sprezzo.app/ru/');
    expect(sitemap).toContain('https://sprezzo.app/de/');
    expect(sitemap).toContain('hreflang="x-default"');
    expect((sitemap.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g) ?? []).length).toBe(3);

    // Verify generated WebVTT captions & 3-language video production spec
    const videoSpec = JSON.parse(readFileSync(resolve(process.cwd(), 'apps/landing/video/spec.json'), 'utf-8')) as {
      durationSeconds: number;
      locales: Record<string, { voiceProfile: string; avatarPrompt: string; scenes: Array<{ id: string; voiceover: string }> }>;
    };
    expect(videoSpec.durationSeconds).toBe(60);
    for (const loc of ['en', 'ru', 'de']) {
      expect(videoSpec.locales[loc]!.scenes.length).toBe(6);
      expect(videoSpec.locales[loc]!.avatarPrompt.length).toBeGreaterThan(40);
      expect(existsSync(resolve(process.cwd(), `apps/landing/video/scripts/${loc}.md`))).toBe(true);

      const vtt = readFileSync(resolve(distRoot, `assets/videos/sprezzo-promo-${loc}.vtt`), 'utf-8');
      expect(vtt.startsWith('WEBVTT')).toBe(true);
      expect(vtt).not.toMatch(/private preview|закрытом превью|four honest lines|четыре честные строки|vier ehrliche Zeilen|waitlist/i);
      const cueMatches = [...vtt.matchAll(/(\d{2}):(\d{2}\.\d{3}) --> (\d{2}):(\d{2}\.\d{3})/g)];
      expect(cueMatches.length).toBe(6);
      let prevEnd = -1;
      for (const m of cueMatches) {
        const start = Number(m[1]) * 60 + Number(m[2]);
        const end = Number(m[3]) * 60 + Number(m[4]);
        expect(end).toBeGreaterThan(start);
        if (prevEnd >= 0) {
          // Strict non-overlapping gap (>= 0.30s) so chapter seeks never stack two captions
          expect(start - prevEnd).toBeGreaterThanOrEqual(0.3);
        }
        prevEnd = end;
      }
    }
  });

  it('handles isolated /api/waitlist signups with email validation, dedup, honeypot drop, IP hashing & hourly rate-limit', async () => {
    const db = createWaitlistD1();
    const env = { WAITLIST_DB: db, WAITLIST_MAX_PER_IP_HOUR: '2' };
    const nowIso = '2026-12-20T10:15:00.000Z';

    // 1) Method guard & Content-Type guard
    const getRes = await handleWaitlistRequest(new Request('https://sprezzo.app/api/waitlist', { method: 'GET' }), env, nowIso);
    expect(getRes.status).toBe(405);

    const badCtRes = await handleWaitlistRequest(
      new Request('https://sprezzo.app/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ email: 'plain@example.com' }),
      }),
      env,
      nowIso
    );
    expect(badCtRes.status).toBe(415);

    // 1b) Non-object JSON payloads (null / array) rejected with 400 invalid_json
    for (const rawPayload of ['null', '[]', '"str"']) {
      const nonObjRes = await handleWaitlistRequest(
        new Request('https://sprezzo.app/api/waitlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
          body: rawPayload,
        }),
        env,
        nowIso
      );
      expect(nonObjRes.status).toBe(400);
      expect(((await nonObjRes.json()) as { error: string }).error).toBe('invalid_json');
    }

    // 2) Invalid email rejected
    const badRes = await handleWaitlistRequest(
      new Request('https://sprezzo.app/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
        body: JSON.stringify({ email: 'not-an-email', locale: 'de' }),
      }),
      env,
      nowIso
    );
    expect(badRes.status).toBe(400);

    // 3) Honeypot bot silently accepted with 200 and ZERO DB writes
    const botRes = await handleWaitlistRequest(
      new Request('https://sprezzo.app/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
        body: JSON.stringify({ email: 'bot@example.com', locale: 'en', website: 'https://spam.example' }),
      }),
      env,
      nowIso
    );
    expect(botRes.status).toBe(200);
    const afterBot = await db.prepare('SELECT COUNT(*) as cnt FROM waitlist_signups').first<{ cnt: number }>();
    expect(afterBot?.cnt).toBe(0);

    // 4) Valid signup persists normalized email + hashed IP (never raw IP!)
    const okRes = await handleWaitlistRequest(
      new Request('https://sprezzo.app/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
        body: JSON.stringify({ email: 'Alice@Example.COM', locale: 'de', referralSource: 'github' }),
      }),
      env,
      nowIso
    );
    expect(okRes.status).toBe(201);
    const okJson = (await okRes.json()) as { ok: boolean; status: string; locale: string };
    expect(okJson).toEqual({ ok: true, status: 'joined', locale: 'de' });

    const stored = await db
      .prepare('SELECT email, locale, ip_hash FROM waitlist_signups WHERE email = ?')
      .bind('alice@example.com')
      .first<{ email: string; locale: string; ip_hash: string }>();
    expect(stored?.email).toBe('alice@example.com');
    expect(stored?.locale).toBe('de');
    expect(stored?.ip_hash).not.toContain('203.0.113.10');
    expect(stored?.ip_hash.length).toBe(64);

    // 5) Duplicate email returns idempotent 200 already_joined
    const dupRes = await handleWaitlistRequest(
      new Request('https://sprezzo.app/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
        body: JSON.stringify({ email: 'alice@example.com', locale: 'de' }),
      }),
      env,
      nowIso
    );
    expect(dupRes.status).toBe(200);
    expect(((await dupRes.json()) as { status: string }).status).toBe('already_joined');

    // 6) Per-IP hourly anti-spam cap (2/hour): 2nd unique signup succeeds, 3rd returns 429
    const secondOk = await handleWaitlistRequest(
      new Request('https://sprezzo.app/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
        body: JSON.stringify({ email: 'bob@example.com', locale: 'ru' }),
      }),
      env,
      nowIso
    );
    expect(secondOk.status).toBe(201);

    const thirdRateLimited = await handleWaitlistRequest(
      new Request('https://sprezzo.app/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
        body: JSON.stringify({ email: 'carol@example.com', locale: 'en' }),
      }),
      env,
      nowIso
    );
    expect(thirdRateLimited.status).toBe(429);

    // 7) Non-numeric WAITLIST_MAX_PER_IP_HOUR falls back to safe default (5/hr) instead of disabling rate-limit
    const badEnv = { WAITLIST_DB: db, WAITLIST_MAX_PER_IP_HOUR: 'not-a-number' };
    for (let i = 1; i <= 5; i++) {
      const r = await handleWaitlistRequest(
        new Request('https://sprezzo.app/api/waitlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.99' },
          body: JSON.stringify({ email: `u${i}@example.com`, locale: 'en' }),
        }),
        badEnv,
        nowIso
      );
      expect(r.status).toBe(201);
    }
    const sixth = await handleWaitlistRequest(
      new Request('https://sprezzo.app/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.99' },
        body: JSON.stringify({ email: 'u6@example.com', locale: 'en' }),
      }),
      badEnv,
      nowIso
    );
    expect(sixth.status).toBe(429);

    // 8) Verify isolated Pages deploy workflow & script enforce main ref, production env & apps/landing cwd for Pages Functions discovery
    const wf = readFileSync(resolve(process.cwd(), '.github/workflows/deploy-landing.yml'), 'utf-8');
    expect(wf).toContain("github.ref == 'refs/heads/main'");
    expect(wf).toContain('environment: production');
    expect(wf).toContain('npm run deploy:landing');
    const deployScript = readFileSync(resolve(process.cwd(), 'scripts/ci-deploy-landing.sh'), 'utf-8');
    expect(deployScript).toContain('cd "$LANDING_DIR"');
    expect(deployScript).toContain('wrangler@4 pages deploy dist');
    expect(deployScript).toContain('d1 migrations apply');
  });
});
