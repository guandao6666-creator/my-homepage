-- Guandao OS 1.5 · Solstice Horizon（星河点歌台：社区歌单推荐、同频共鸣与风格筛选）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_jukebox_tracks (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  genre TEXT NOT NULL DEFAULT 'lofi',
  note TEXT NOT NULL DEFAULT '',
  link_url TEXT NOT NULL DEFAULT '',
  vibe_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_jukebox_active_vibe
  ON community_jukebox_tracks (status, vibe_count DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_jukebox_active_time
  ON community_jukebox_tracks (status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_jukebox_vibes (
  track_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (track_id, user_id),
  FOREIGN KEY (track_id) REFERENCES community_jukebox_tracks(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
