-- Guandao OS 1.2 · Starlight Studio（星光漂流瓶：扔瓶、捞瓶、点亮星光、匿名/实名回信）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_drift_bottles (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT 'wish',
  content TEXT NOT NULL,
  anonymous INTEGER NOT NULL DEFAULT 0,
  star_count INTEGER NOT NULL DEFAULT 0,
  reply_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_drift_bottles_active_time
  ON community_drift_bottles (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_drift_bottles_author
  ON community_drift_bottles (author_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_drift_bottle_stars (
  bottle_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (bottle_id, user_id),
  FOREIGN KEY (bottle_id) REFERENCES community_drift_bottles(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS community_drift_bottle_replies (
  id TEXT PRIMARY KEY,
  bottle_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  content TEXT NOT NULL,
  anonymous INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (bottle_id) REFERENCES community_drift_bottles(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_drift_bottle_replies_bottle
  ON community_drift_bottle_replies (bottle_id, created_at ASC);
