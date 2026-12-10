-- Guandao OS 1.8 · Solstice Atlas（社区目标共学室：公开目标立 Flag、组队共学打卡与加油助威）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_sprints (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'study',
  summary TEXT NOT NULL DEFAULT '',
  target_count INTEGER NOT NULL DEFAULT 21,
  unit TEXT NOT NULL DEFAULT '天',
  current_count INTEGER NOT NULL DEFAULT 0,
  member_count INTEGER NOT NULL DEFAULT 1,
  cheer_count INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sprints_active_time
  ON community_sprints (status, completed, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_sprints_category
  ON community_sprints (status, category, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_sprints_popular
  ON community_sprints (status, cheer_count DESC, member_count DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS community_sprint_members (
  sprint_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  progress_count INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  last_checkin_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (sprint_id, user_id),
  FOREIGN KEY (sprint_id) REFERENCES community_sprints(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sprint_members_user
  ON community_sprint_members (user_id, joined_at DESC);

CREATE TABLE IF NOT EXISTS community_sprint_logs (
  id TEXT PRIMARY KEY,
  sprint_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  note TEXT NOT NULL,
  delta INTEGER NOT NULL DEFAULT 1,
  day_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (sprint_id) REFERENCES community_sprints(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sprint_logs_sprint
  ON community_sprint_logs (sprint_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_sprint_cheers (
  sprint_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (sprint_id, user_id),
  FOREIGN KEY (sprint_id) REFERENCES community_sprints(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
