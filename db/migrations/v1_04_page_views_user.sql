-- v1.3：访问统计记录登录用户，用于查看登录用户活跃度
-- 仅增量变更，保留现有访问记录（历史记录 user_id 为 NULL，按匿名访客统计）
ALTER TABLE page_views ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_page_views_user_created ON page_views(user_id, created_at);
