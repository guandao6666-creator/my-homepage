-- Guandao OS 1.13 · Deneb Deck（修复 creator_profiles 兼容视图）
--
-- 背景：1.2 ~ 1.13 的 12 个社区互动模块（漂流瓶/像素墙/时光胶囊/点歌台/百宝箱/互助答疑/目标共学/
-- 宝藏清单/观点辩论/灵感心愿墙/作品展厅/活动日程）均通过 LEFT JOIN creator_profiles 读取作者昵称、
-- handle 与头像，而基础库中实际存储表为 users + community_profiles。
-- 本迁移创建只读视图 creator_profiles 聚合 users 与 community_profiles，零停机即时修复全部 12 个模块。
-- 回滚方式：DROP VIEW IF EXISTS creator_profiles;

CREATE VIEW IF NOT EXISTS creator_profiles AS
SELECT
  u.id AS user_id,
  COALESCE(NULLIF(u.github_username, ''), SUBSTR(u.id, 1, 8)) AS handle,
  COALESCE(NULLIF(p.display_name, ''), NULLIF(u.display_name, ''), NULLIF(u.github_username, ''), '社区成员') AS display_name,
  CASE
    WHEN p.avatar_asset_id IS NOT NULL AND p.avatar_asset_id != '' THEN '/api/community/media/' || p.avatar_asset_id
    ELSE u.avatar_url
  END AS avatar_url
FROM users u
LEFT JOIN community_profiles p ON p.user_id = u.id;
