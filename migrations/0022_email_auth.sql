-- Guandao OS 2.4 · 邮箱注册与密码登录支持
--
-- 背景：
--   此前账号体系仅支持 GitHub OAuth 登录，访客若无 GitHub 账号无法加入社区。
--   users 表自 0001 起已具备 email NOT NULL UNIQUE 列，且 github_id 可为空；
--   本迁移增量补充 password_hash 与 auth_provider 两列及小写邮箱索引，
--   完全兼容既有 GitHub 账号与 Session/设备/社区体系。
--
-- 回滚方式：
--   仅新增可空/带默认值列与索引，不修改既有数据；回滚可在备份 D1 后移除索引并停用邮箱注册路由。

ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'github';

CREATE INDEX IF NOT EXISTS idx_users_email_lower
  ON users (LOWER(email));
