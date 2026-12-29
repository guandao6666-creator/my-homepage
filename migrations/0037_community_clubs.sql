-- Guandao OS 1.14 · Rigel Suite（社区共读与书影音评：书籍/影视/课程/播客/游戏共读、星级评价、金句摘录与防剧透书评）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_club_entries (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'book',
  title TEXT NOT NULL,
  creator_name TEXT NOT NULL DEFAULT '',
  release_year INTEGER NOT NULL DEFAULT 0,
  rating INTEGER NOT NULL DEFAULT 5,
  progress_state TEXT NOT NULL DEFAULT 'reading',
  summary TEXT NOT NULL DEFAULT '',
  ref_url TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  endorse_count INTEGER NOT NULL DEFAULT 0,
  note_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_club_entries_active_recent
  ON community_club_entries (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_club_entries_media_recent
  ON community_club_entries (status, media_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_club_entries_hot
  ON community_club_entries (status, endorse_count DESC, rating DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_club_entries_author
  ON community_club_entries (author_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_club_endorses (
  entry_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (entry_id, user_id),
  FOREIGN KEY (entry_id) REFERENCES community_club_entries(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_club_endorses_user
  ON community_club_endorses (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_club_notes (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'review',
  progress_pct INTEGER NOT NULL DEFAULT 0,
  spoiler INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (entry_id) REFERENCES community_club_entries(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_club_notes_parent
  ON community_club_notes (entry_id, status, created_at ASC);
