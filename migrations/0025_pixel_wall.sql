-- Guandao OS 1.3 · Nebula Arcade（星云像素画板：全社区共创 24x16 实时像素壁画）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_pixel_cells (
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  color TEXT NOT NULL,
  author_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (x, y),
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pixel_cells_author
  ON community_pixel_cells (author_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_pixel_cells_updated
  ON community_pixel_cells (updated_at DESC);
