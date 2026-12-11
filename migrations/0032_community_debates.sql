-- Guandao OS 1.10 · Polaris Atelier（社区观点辩论场：结构化正反议题、立场投票与论点认同）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_debates (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'tech',
  context TEXT NOT NULL DEFAULT '',
  pro_label TEXT NOT NULL DEFAULT '正方支持',
  con_label TEXT NOT NULL DEFAULT '反方观点',
  pro_votes INTEGER NOT NULL DEFAULT 0,
  con_votes INTEGER NOT NULL DEFAULT 0,
  neutral_votes INTEGER NOT NULL DEFAULT 0,
  arg_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_debates_active_time
  ON community_debates (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_debates_category
  ON community_debates (status, category, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_debates_hot
  ON community_debates (status, arg_count DESC, pro_votes DESC, con_votes DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS community_debate_votes (
  debate_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  stance TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (debate_id, user_id),
  FOREIGN KEY (debate_id) REFERENCES community_debates(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_debate_votes_user
  ON community_debate_votes (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS community_debate_args (
  id TEXT PRIMARY KEY,
  debate_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  stance TEXT NOT NULL DEFAULT 'pro',
  body TEXT NOT NULL,
  endorse_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (debate_id) REFERENCES community_debates(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_debate_args_parent
  ON community_debate_args (debate_id, status, endorse_count DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS community_debate_arg_upvotes (
  arg_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (arg_id, user_id),
  FOREIGN KEY (arg_id) REFERENCES community_debate_args(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_debate_arg_upvotes_user
  ON community_debate_arg_upvotes (user_id, created_at DESC);
