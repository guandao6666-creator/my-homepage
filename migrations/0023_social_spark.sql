-- Guandao OS 1.1 · Social Spark（表情表态、动态投票、每日心情打卡、拍一拍）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_moment_reactions (
  moment_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (moment_id, user_id, emoji),
  FOREIGN KEY (moment_id) REFERENCES community_moments(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_moment_reactions_moment
  ON community_moment_reactions (moment_id, emoji);

CREATE TABLE IF NOT EXISTS community_moment_polls (
  moment_id TEXT PRIMARY KEY,
  options_json TEXT NOT NULL,
  closes_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (moment_id) REFERENCES community_moments(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS community_moment_poll_votes (
  moment_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  option_index INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (moment_id, user_id),
  FOREIGN KEY (moment_id) REFERENCES community_moments(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_moment_poll_votes_moment
  ON community_moment_poll_votes (moment_id, option_index);

CREATE TABLE IF NOT EXISTS community_checkins (
  user_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  mood TEXT NOT NULL DEFAULT 'spark',
  note TEXT NOT NULL DEFAULT '',
  streak INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_checkins_day
  ON community_checkins (day_key, created_at DESC);

CREATE TABLE IF NOT EXISTS community_pokes (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_pokes_pair
  ON community_pokes (sender_id, recipient_id, created_at DESC);
