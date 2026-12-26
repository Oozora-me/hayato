-- v1.1：明确三个内置空间的默认权限
-- 专业赛事空间 / Oozora空间：公开、不允许注册、不允许成员上传
-- 合工之家空间：公开、允许注册、允许成员上传
UPDATE spaces
SET is_public = 1,
    allow_register = CASE WHEN slug = 'hegong' THEN 1 ELSE 0 END,
    allow_member_upload = CASE WHEN slug = 'hegong' THEN 1 ELSE 0 END
WHERE slug IN ('pro-events', 'oozora', 'hegong');
