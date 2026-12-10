-- Guandao OS 1.7 · Meridian Craft（社区互助答疑台：结构化问答、最佳答案采纳与有帮助投票）
--
-- 纯增量建表（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS），
-- 不修改任何已有表结构，支持零停机滚动升级。

CREATE TABLE IF NOT EXISTS community_qa_questions (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'dev',
  body TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  solved INTEGER NOT NULL DEFAULT 0,
  accepted_answer_id TEXT,
  answer_count INTEGER NOT NULL DEFAULT 0,
  upvote_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_qa_q_active_time
  ON community_qa_questions (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_qa_q_active_solved
  ON community_qa_questions (status, solved, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_qa_q_category
  ON community_qa_questions (status, category, updated_at DESC);

CREATE TABLE IF NOT EXISTS community_qa_answers (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  upvote_count INTEGER NOT NULL DEFAULT 0,
  is_accepted INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (question_id) REFERENCES community_qa_questions(id) ON DELETE CASCADE,
  FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_qa_a_question
  ON community_qa_answers (question_id, status, is_accepted DESC, upvote_count DESC, created_at ASC);

CREATE TABLE IF NOT EXISTS community_qa_answer_upvotes (
  answer_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (answer_id, user_id),
  FOREIGN KEY (answer_id) REFERENCES community_qa_answers(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
