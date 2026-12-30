-- Guandao OS 2.0.1 · Sirius Nova（社区桌面装备与工作流陈列馆：桌搭/EDC/Homelab/书房/移动办公装备清单、预算核算、灵感收藏与装备交流）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_setups (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'desk',
  style_tag TEXT NOT NULL DEFAULT 'minimal',
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'CNY',
  total_budget INTEGER NOT NULL DEFAULT 0,
  gear_json TEXT NOT NULL DEFAULT '[]',
  gear_count INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '',
  inspire_count INTEGER NOT NULL DEFAULT 0,
  note_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_setups_active_recent
  ON community_setups (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_setups_category_recent
  ON community_setups (status, category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_setups_hot
  ON community_setups (status, inspire_count DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_setups_author
  ON community_setups (author_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_setup_inspires (
  setup_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (setup_id, user_id),
  FOREIGN KEY (setup_id) REFERENCES community_setups(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_setup_inspires_user
  ON community_setup_inspires (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_setup_notes (
  id TEXT PRIMARY KEY,
  setup_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'question',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (setup_id) REFERENCES community_setups(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_setup_notes_parent
  ON community_setup_notes (setup_id, status, created_at ASC);
