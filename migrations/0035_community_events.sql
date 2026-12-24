-- Guandao OS 1.13 · Deneb Deck（社区活动与共创日程：活动发起、名额报名 RSVP、公告与讨论）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_events (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'meetup',
  mode TEXT NOT NULL DEFAULT 'online',
  location TEXT NOT NULL DEFAULT '',
  join_url TEXT NOT NULL DEFAULT '',
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 0,
  going_count INTEGER NOT NULL DEFAULT 0,
  interested_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '',
  event_state TEXT NOT NULL DEFAULT 'scheduled',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_events_active_starts
  ON community_events (status, event_state, starts_at ASC);

CREATE INDEX IF NOT EXISTS idx_events_category_starts
  ON community_events (status, category, starts_at ASC);

CREATE INDEX IF NOT EXISTS idx_events_hot
  ON community_events (status, going_count DESC, interested_count DESC, starts_at ASC);

CREATE TABLE IF NOT EXISTS community_event_rsvps (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  rsvp_status TEXT NOT NULL DEFAULT 'going',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id),
  FOREIGN KEY (event_id) REFERENCES community_events(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_event_rsvps_user
  ON community_event_rsvps (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_event_rsvps_event_status
  ON community_event_rsvps (event_id, rsvp_status, created_at ASC);

CREATE TABLE IF NOT EXISTS community_event_comments (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  is_announcement INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (event_id) REFERENCES community_events(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_event_comments_parent
  ON community_event_comments (event_id, status, created_at ASC);
