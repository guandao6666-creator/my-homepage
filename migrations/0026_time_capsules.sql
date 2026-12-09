-- Guandao OS 1.4 · Aurora Cosmos（时光胶囊：定时解封信件、公开/私密胶囊、期待值与祝福）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_time_capsules (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  mood TEXT NOT NULL DEFAULT 'hope',
  visibility TEXT NOT NULL DEFAULT 'public',
  unlock_at INTEGER NOT NULL,
  cheer_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_time_capsules_public_unlock
  ON community_time_capsules (status, visibility, unlock_at ASC);

CREATE INDEX IF NOT EXISTS idx_time_capsules_author
  ON community_time_capsules (author_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_time_capsule_cheers (
  capsule_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (capsule_id, user_id),
  FOREIGN KEY (capsule_id) REFERENCES community_time_capsules(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
