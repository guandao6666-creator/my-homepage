-- Guandao OS 1.9 · Equinox Forge（社区宝藏清单广场：结构化资源合集、共建条目与收藏）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_collections (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'dev',
  description TEXT NOT NULL DEFAULT '',
  allow_contribute INTEGER NOT NULL DEFAULT 1,
  item_count INTEGER NOT NULL DEFAULT 0,
  star_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_collections_active_time
  ON community_collections (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_collections_category
  ON community_collections (status, category, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_collections_popular
  ON community_collections (status, star_count DESC, item_count DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS community_collection_items (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (collection_id) REFERENCES community_collections(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_collection_items_parent
  ON community_collection_items (collection_id, status, sort_order ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS community_collection_stars (
  collection_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (collection_id, user_id),
  FOREIGN KEY (collection_id) REFERENCES community_collections(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_collection_stars_user
  ON community_collection_stars (user_id, created_at DESC);
