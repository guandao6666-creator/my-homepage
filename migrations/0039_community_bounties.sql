-- Guandao OS 2.0.1 · Sirius Nova（社区微任务与技能互换广场：求助微任务/技能互换/共创招募、应征接力、确认结对与进度流转）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_bounties (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'help',
  domain TEXT NOT NULL DEFAULT 'code',
  effort TEXT NOT NULL DEFAULT 'quick',
  state TEXT NOT NULL DEFAULT 'open',
  title TEXT NOT NULL,
  need_detail TEXT NOT NULL DEFAULT '',
  offer_detail TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  claim_count INTEGER NOT NULL DEFAULT 0,
  cheer_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_bounties_active_recent
  ON community_bounties (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bounties_state_mode
  ON community_bounties (status, state, mode, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bounties_hot
  ON community_bounties (status, cheer_count DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bounties_author
  ON community_bounties (author_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_bounty_claims (
  id TEXT PRIMARY KEY,
  bounty_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  pitch TEXT NOT NULL DEFAULT '',
  claim_status TEXT NOT NULL DEFAULT 'pending',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (bounty_id) REFERENCES community_bounties(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_bounty_claims_parent
  ON community_bounty_claims (bounty_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_bounty_claims_user
  ON community_bounty_claims (user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_bounty_cheers (
  bounty_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (bounty_id, user_id),
  FOREIGN KEY (bounty_id) REFERENCES community_bounties(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
