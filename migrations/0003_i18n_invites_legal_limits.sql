-- Localization (RU/EN/DE), Referral Invite Graph, Legal Consent Gate,
-- Admin Ban List, and Per-User Hard Anti-Abuse Limits.
-- Strict privacy isolation: referral graph & usage monitoring rely on opaque SHA-256 hashes only.

ALTER TABLE tenants ADD COLUMN locale TEXT NOT NULL DEFAULT 'ru';
ALTER TABLE tenants ADD COLUMN locale_explicit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tenants ADD COLUMN invited_by_tenant_id TEXT;
ALTER TABLE tenants ADD COLUMN invite_code_used TEXT;
ALTER TABLE tenants ADD COLUMN invite_quota INTEGER NOT NULL DEFAULT 3;
ALTER TABLE tenants ADD COLUMN legal_version_accepted TEXT;
ALTER TABLE tenants ADD COLUMN legal_accepted_at TEXT;
ALTER TABLE tenants ADD COLUMN daily_request_limit INTEGER;
ALTER TABLE tenants ADD COLUMN monthly_request_limit INTEGER;
ALTER TABLE tenants ADD COLUMN daily_token_limit INTEGER;
ALTER TABLE tenants ADD COLUMN monthly_token_limit INTEGER;
ALTER TABLE tenants ADD COLUMN daily_spend_limit_usd REAL;
ALTER TABLE tenants ADD COLUMN monthly_spend_limit_usd REAL;

CREATE TABLE IF NOT EXISTS invites (
  code TEXT PRIMARY KEY,
  issuer_tenant_id TEXT REFERENCES tenants(tenant_id) ON DELETE SET NULL,
  issuer_tenant_hash TEXT NOT NULL,
  max_uses INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT,
  expires_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invites_issuer ON invites(issuer_tenant_id);
CREATE INDEX IF NOT EXISTS idx_invites_issuer_hash ON invites(issuer_tenant_hash);

CREATE TABLE IF NOT EXISTS referral_edges (
  edge_id TEXT PRIMARY KEY,
  parent_tenant_hash TEXT NOT NULL,
  child_tenant_hash TEXT NOT NULL UNIQUE,
  invite_code TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_referral_edges_parent ON referral_edges(parent_tenant_hash);
CREATE INDEX IF NOT EXISTS idx_referral_edges_created ON referral_edges(created_at DESC);

-- Keyed by tg_user_id_hash so bans persist even if a user invokes /delete_me.
CREATE TABLE IF NOT EXISTS banned_users (
  tg_user_id_hash TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT '',
  banned_by TEXT NOT NULL DEFAULT 'admin',
  banned_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_banned_users_banned_at ON banned_users(banned_at DESC);
