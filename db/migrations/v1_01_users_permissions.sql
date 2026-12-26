-- v1：用户体系、空间权限与个人牌集
-- 仅增量变更，保留现有空间/牌集/牌局数据

ALTER TABLE spaces ADD COLUMN allow_register INTEGER NOT NULL DEFAULT 0;
ALTER TABLE spaces ADD COLUMN allow_member_upload INTEGER NOT NULL DEFAULT 1;

ALTER TABLE collections ADD COLUMN owner_user_id INTEGER;
ALTER TABLE collections ADD COLUMN is_personal INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_collections_owner ON collections(owner_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_personal_unique
  ON collections(owner_user_id, space_id)
  WHERE is_personal = 1 AND owner_user_id IS NOT NULL;

-- 首期仅合工之家空间开放注册；所有空间默认允许成员拥有个人牌集并上传
UPDATE spaces
SET allow_register = CASE WHEN slug = 'hegong' THEN 1 ELSE 0 END,
    allow_member_upload = 1;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT,
  ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS space_members (
  space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'viewer',
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (space_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_space_members_user ON space_members(user_id);
