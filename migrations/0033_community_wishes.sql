-- Guandao OS 1.11 · Vega Foundry（社区灵感与心愿墙：功能许愿、热度投票、进度流转与结构化反馈）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_wishes (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'feature',
  stage TEXT NOT NULL DEFAULT 'open',
  summary TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  upvote_count INTEGER NOT NULL DEFAULT 0,
  note_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_wishes_active_time
  ON community_wishes (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_wishes_category
  ON community_wishes (status, category, upvote_count DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_wishes_stage
  ON community_wishes (status, stage, upvote_count DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_wishes_hot
  ON community_wishes (status, upvote_count DESC, note_count DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS community_wish_votes (
  wish_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (wish_id, user_id),
  FOREIGN KEY (wish_id) REFERENCES community_wishes(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_wish_votes_user
  ON community_wish_votes (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_wish_notes (
  id TEXT PRIMARY KEY,
  wish_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'suggestion',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (wish_id) REFERENCES community_wishes(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_wish_notes_parent
  ON community_wish_notes (wish_id, status, created_at ASC);
