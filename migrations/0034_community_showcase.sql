-- Guandao OS 1.12 · Altair Studio（社区作品展厅与更新日志：作品展示、版本迭代日志、点赞推荐与结构化评测反馈）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_showcases (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'webapp',
  stage TEXT NOT NULL DEFAULT 'launched',
  version_label TEXT NOT NULL DEFAULT 'v1.0',
  demo_url TEXT NOT NULL DEFAULT '',
  repo_url TEXT NOT NULL DEFAULT '',
  stack_tags TEXT NOT NULL DEFAULT '',
  applaud_count INTEGER NOT NULL DEFAULT 0,
  feedback_count INTEGER NOT NULL DEFAULT 0,
  update_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_showcases_active_time
  ON community_showcases (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_showcases_category
  ON community_showcases (status, category, applaud_count DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_showcases_stage
  ON community_showcases (status, stage, applaud_count DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_showcases_hot
  ON community_showcases (status, applaud_count DESC, feedback_count DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS community_showcase_applauds (
  showcase_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (showcase_id, user_id),
  FOREIGN KEY (showcase_id) REFERENCES community_showcases(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_showcase_applauds_user
  ON community_showcase_applauds (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_showcase_updates (
  id TEXT PRIMARY KEY,
  showcase_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  version_label TEXT NOT NULL,
  notes TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (showcase_id) REFERENCES community_showcases(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_showcase_updates_parent
  ON community_showcase_updates (showcase_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_showcase_feedback (
  id TEXT PRIMARY KEY,
  showcase_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'review',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (showcase_id) REFERENCES community_showcases(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_showcase_feedback_parent
  ON community_showcase_feedback (showcase_id, status, created_at ASC);
