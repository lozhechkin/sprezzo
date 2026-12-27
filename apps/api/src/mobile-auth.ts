/**
 * Independent mobile authentication (Sign in with Apple RS256 JWKS verification
 * + stateless HMAC-SHA256 Bearer session tokens) for the native iOS app.
 * Zero DB migrations, zero PII stored (only sha256Hex("apple:" + sub)).
 */

import { constantTimeEqual } from './telegram-auth.js';

const DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const APPLE_ISSUER = 'https://appleid.apple.com';
const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';
const JWKS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface VerifiedAppleIdentity {
  sub: string;
}

export type AppleIdentityVerifier = (
  identityToken: string,
  options?: { expectedAudience?: string; nowUnixSec?: number }
) => Promise<VerifiedAppleIdentity | null>;

export interface VerifiedMobileSession {
  tenantHash: string;
  provider: 'apple';
  exp: number;
}

interface AppleJwk {
  kty: string;
  kid: string;
  use?: string;
  alg?: string;
  n: string;
  e: string;
}

interface JwksCacheEntry {
  keys: AppleJwk[];
  fetchedAtMs: number;
}

let cachedAppleJwks: JwksCacheEntry | null = null;

function toFreshBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const keyBytes = new TextEncoder().encode(secret);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    toFreshBuffer(keyBytes),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const msgBytes = new TextEncoder().encode(message);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, toFreshBuffer(msgBytes)));
  return Array.from(sig)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input + '='.repeat((4 - (input.length % 4)) % 4);
  const standard = padded.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const binary = atob(standard);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function decodeJsonSegment<T>(segment: string): T | null {
  const bytes = base64UrlDecode(segment);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

export async function signMobileSessionToken(params: {
  tenantHash: string;
  provider?: 'apple';
  secret: string;
  ttlSeconds?: number;
  nowUnixSec?: number;
}): Promise<{ token: string; expiresAt: string; exp: number }> {
  const now = params.nowUnixSec ?? Math.floor(Date.now() / 1000);
  const ttl = Math.max(60, Math.min(params.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS, 30 * 24 * 60 * 60));
  const exp = now + ttl;
  const payload = {
    v: 1,
    sub: params.tenantHash,
    prv: params.provider ?? 'apple',
    iat: now,
    exp,
  };
  const payloadB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSha256Hex(params.secret, `spz1.${payloadB64}`);
  return {
    token: `spz1.${payloadB64}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
    exp,
  };
}

export async function verifyMobileSessionToken(
  token: string,
  secret: string,
  nowUnixSec = Math.floor(Date.now() / 1000)
): Promise<VerifiedMobileSession | null> {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [prefix, payloadB64, providedSig] = parts;
  if (prefix !== 'spz1' || !payloadB64 || !providedSig) return null;

  const expectedSig = await hmacSha256Hex(secret, `spz1.${payloadB64}`);
  if (!constantTimeEqual(expectedSig, providedSig.toLowerCase())) {
    return null;
  }

  const payload = decodeJsonSegment<{
    v?: unknown;
    sub?: unknown;
    prv?: unknown;
    exp?: unknown;
  }>(payloadB64);
  if (!payload || payload.v !== 1 || payload.prv !== 'apple') return null;
  if (typeof payload.sub !== 'string' || !/^[a-f0-9]{32,128}$/i.test(payload.sub)) return null;
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp < nowUnixSec) {
    return null;
  }

  return {
    tenantHash: payload.sub,
    provider: 'apple',
    exp: payload.exp,
  };
}

async function fetchAppleJwks(fetchImpl: typeof fetch, forceRefresh: boolean): Promise<AppleJwk[]> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedAppleJwks && nowMs - cachedAppleJwks.fetchedAtMs < JWKS_CACHE_TTL_MS) {
    return cachedAppleJwks.keys;
  }
  const res = await fetchImpl(APPLE_JWKS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { keys?: AppleJwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  if (keys.length > 0) {
    cachedAppleJwks = { keys, fetchedAtMs: nowMs };
  }
  return keys;
}

export async function verifyAppleIdentityToken(
  identityToken: string,
  options?: {
    expectedAudience?: string;
    fetchImpl?: typeof fetch;
    nowUnixSec?: number;
  }
): Promise<VerifiedAppleIdentity | null> {
  if (!identityToken || typeof identityToken !== 'string') return null;
  const parts = identityToken.trim().split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const header = decodeJsonSegment<{ alg?: unknown; kid?: unknown }>(headerB64);
  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    return null;
  }

  const payload = decodeJsonSegment<{
    iss?: unknown;
    sub?: unknown;
    aud?: unknown;
    exp?: unknown;
  }>(payloadB64);
  const now = options?.nowUnixSec ?? Math.floor(Date.now() / 1000);
  if (!payload || payload.iss !== APPLE_ISSUER) return null;
  if (typeof payload.sub !== 'string' || payload.sub.trim().length < 4 || payload.sub.length > 256) {
    return null;
  }
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= now) {
    return null;
  }

  const expectedAud = options?.expectedAudience?.trim();
  if (expectedAud) {
    const audOk =
      payload.aud === expectedAud ||
      (Array.isArray(payload.aud) && payload.aud.includes(expectedAud));
    if (!audOk) return null;
  }

  const sigBytes = base64UrlDecode(sigB64);
  if (!sigBytes || sigBytes.byteLength === 0) return null;

  const fetchImpl = options?.fetchImpl ?? fetch;
  let keys = await fetchAppleJwks(fetchImpl, false);
  let jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
  if (!jwk) {
    keys = await fetchAppleJwks(fetchImpl, true);
    jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
  }
  if (!jwk) return null;

  try {
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      jwk as JsonWebKey,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      toFreshBuffer(sigBytes),
      toFreshBuffer(signingInput)
    );
    if (!ok) return null;
    return { sub: payload.sub.trim() };
  } catch {
    return null;
  }
}

export function resetAppleJwksCacheForTests(): void {
  cachedAppleJwks = null;
}
