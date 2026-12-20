-- Isolated Cloudflare D1 schema for sprezzo.style Private Preview Waitlist
-- Zero PII beyond explicitly submitted waitlist email; IP addresses are never stored raw (SHA-256 hash only).

CREATE TABLE IF NOT EXISTS waitlist_signups (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ru', 'de')),
  referral_source TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_waitlist_created ON waitlist_signups(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_waitlist_ip_created ON waitlist_signups(ip_hash, created_at);
