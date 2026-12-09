-- Guandao OS 2.4 · 社交大升级（动态广场、站内私信、屏蔽关系）
--
-- 背景：
--   此前 Guandao Community 仅支持正式作品包发布与作品评论，缺少日常轻量社交动态、
--   用户 1v1 站内私信以及用户拉黑/屏蔽保护。本迁移新增 5 张纯增量表与配套索引。
--
-- 回滚方式：
--   本迁移仅做 CREATE TABLE IF NOT EXISTS 与 CREATE INDEX IF NOT EXISTS，
--   不改动任何已有表结构；如需回滚可在备份 D1 后删除本迁移新增的 5 张表。

CREATE TABLE IF NOT EXISTS community_moments (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  content TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT 'general',
  visibility TEXT NOT NULL DEFAULT 'public',
  like_count INTEGER NOT NULL DEFAULT 0,
  reply_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_moments_feed
  ON community_moments (status, visibility, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_moments_author
  ON community_moments (author_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_moments_topic
  ON community_moments (topic, status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_moment_likes (
  moment_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (moment_id, user_id),
  FOREIGN KEY (moment_id) REFERENCES community_moments(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_moment_likes_user
  ON community_moment_likes (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_moment_replies (
  id TEXT PRIMARY KEY,
  moment_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  reply_to_user_id TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (moment_id) REFERENCES community_moments(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_moment_replies_moment
  ON community_moment_replies (moment_id, status, created_at ASC);

CREATE TABLE IF NOT EXISTS community_messages (
  id TEXT PRIMARY KEY,
  conversation_key TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at INTEGER,
  deleted_by_sender INTEGER NOT NULL DEFAULT 0,
  deleted_by_recipient INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_messages_conv
  ON community_messages (conversation_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_messages_recipient_unread
  ON community_messages (recipient_id, read_at, deleted_by_recipient, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_messages_sender
  ON community_messages (sender_id, deleted_by_sender, created_at DESC);

CREATE TABLE IF NOT EXISTS community_blocks (
  blocker_id TEXT NOT NULL,
  blocked_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_blocks_blocked
  ON community_blocks (blocked_id, created_at DESC);
