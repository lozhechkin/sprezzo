import type { SqlDatabase } from '@sprezzo/domain';

export interface WaitlistEnv {
  WAITLIST_DB?: SqlDatabase;
  WAITLIST_MAX_PER_IP_HOUR?: string;
}

type LandingLocale = 'en' | 'ru' | 'de';

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

function normalizeLocale(raw: unknown): LandingLocale {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (s === 'ru' || s === 'de' || s === 'en') return s;
  return 'en';
}

function parseMaxPerHour(raw: string | undefined, fallback = 5): number {
  if (raw == null || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.floor(n);
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function handleWaitlistRequest(
  request: Request,
  env: WaitlistEnv,
  nowIso: string = new Date().toISOString()
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
  }

  const contentType = (request.headers.get('Content-Type') ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return jsonResponse({ ok: false, error: 'unsupported_media_type' }, 415);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }
  const body = rawBody as Record<string, unknown>;

  const locale = normalizeLocale(body.locale);

  // Honeypot spam trap: bots filling hidden "website" / "company" field are silently ignored without DB writes.
  const honeypot =
    (typeof body.website === 'string' ? body.website.trim() : '') ||
    (typeof body.company === 'string' ? body.company.trim() : '');
  if (honeypot.length > 0) {
    return jsonResponse({ ok: true, status: 'accepted', locale }, 200);
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return jsonResponse({ ok: false, error: 'invalid_email', locale }, 400);
  }

  const referralSource =
    typeof body.referralSource === 'string'
      ? body.referralSource.trim().replace(/[\r\n\t]+/g, ' ').slice(0, 120)
      : '';

  if (!env.WAITLIST_DB) {
    return jsonResponse({ ok: false, error: 'waitlist_storage_not_configured', locale }, 503);
  }

  const rawIp =
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'unknown';
  const ipHash = await sha256Hex(`sprezzo-wl:${rawIp}`);

  // Per-IP hourly anti-spam cap (default 5 signups/hour; guarded against non-numeric env var)
  const maxPerHour = parseMaxPerHour(env.WAITLIST_MAX_PER_IP_HOUR, 5);
  const hourPrefix = nowIso.slice(0, 13);
  const ipCountRow = await env.WAITLIST_DB
    .prepare('SELECT COUNT(*) as cnt FROM waitlist_signups WHERE ip_hash = ? AND created_at LIKE ?')
    .bind(ipHash, `${hourPrefix}%`)
    .first<Record<string, unknown>>();
  if (Number(ipCountRow?.cnt ?? 0) >= maxPerHour) {
    return jsonResponse({ ok: false, error: 'rate_limited', locale }, 429);
  }

  const existing = await env.WAITLIST_DB
    .prepare('SELECT id FROM waitlist_signups WHERE email = ? LIMIT 1')
    .bind(email)
    .first<Record<string, unknown>>();
  if (existing) {
    return jsonResponse({ ok: true, status: 'already_joined', locale }, 200);
  }

  const id = `wl_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  try {
    const insertRes = (await env.WAITLIST_DB
      .prepare(
        `INSERT OR IGNORE INTO waitlist_signups (id, email, locale, referral_source, ip_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(id, email, locale, referralSource, ipHash, nowIso)
      .run()) as { success: boolean; meta?: { changes?: number } };

    if (insertRes.meta?.changes !== undefined && insertRes.meta.changes === 0) {
      return jsonResponse({ ok: true, status: 'already_joined', locale }, 200);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/unique|constraint/i.test(msg)) {
      return jsonResponse({ ok: true, status: 'already_joined', locale }, 200);
    }
    throw err;
  }

  return jsonResponse({ ok: true, status: 'joined', locale }, 201);
}

/** Cloudflare Pages Functions entrypoint for POST /api/waitlist */
export async function onRequestPost(context: { request: Request; env: WaitlistEnv }): Promise<Response> {
  return handleWaitlistRequest(context.request, context.env);
}
