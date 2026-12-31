-- 练习场：体系（含历史版本）、练习记录、预置标签与默认设置（只新增，不改旧表）

CREATE TABLE IF NOT EXISTS bidding_systems (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  base_system_id INTEGER REFERENCES bidding_systems(id) ON DELETE SET NULL,
  definition_json TEXT NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 0,
  is_deleted INTEGER NOT NULL DEFAULT 0,
  taken_down_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bidding_systems_public ON bidding_systems(is_public, is_deleted, updated_at);
CREATE INDEX IF NOT EXISTS idx_bidding_systems_owner ON bidding_systems(owner_user_id, is_deleted);

CREATE TABLE IF NOT EXISTS bidding_system_versions (
  system_id INTEGER NOT NULL REFERENCES bidding_systems(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL,
  definition_json TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (system_id, version)
);

CREATE TABLE IF NOT EXISTS practice_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL,
  user_seat TEXT NOT NULL,
  dealer TEXT NOT NULL,
  vulnerability TEXT NOT NULL,
  seed TEXT NOT NULL,
  deal_spec_json TEXT NOT NULL,
  deal_json TEXT NOT NULL,
  ns_system_id INTEGER NOT NULL,
  ns_system_version INTEGER NOT NULL,
  ns_overrides_json TEXT NOT NULL DEFAULT '{}',
  ew_system_id INTEGER,
  ew_system_version INTEGER,
  ew_overrides_json TEXT NOT NULL DEFAULT '{}',
  engine_config_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'auction_ended',
  calls_json TEXT NOT NULL DEFAULT '[]',
  decisions_json TEXT NOT NULL DEFAULT '[]',
  contract_label TEXT,
  dd_json TEXT,
  play_json TEXT,
  llm_json TEXT,
  saved_board_id INTEGER REFERENCES boards(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (ns_system_id, ns_system_version) REFERENCES bidding_system_versions(system_id, version),
  FOREIGN KEY (ew_system_id, ew_system_version) REFERENCES bidding_system_versions(system_id, version)
);
CREATE INDEX IF NOT EXISTS idx_practice_sessions_user ON practice_sessions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_practice_sessions_saved_board ON practice_sessions(saved_board_id);

INSERT OR IGNORE INTO tags (slug, name, category, description, sort_order) VALUES
  ('practice', '练习场', '练习', '练习场保存的牌局（自动打标）', 100);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('practice_require_login', '0'),
  ('practice_access', '{"requireLogin":false,"allow":"admins","userIds":[]}'),
  ('practice_llm_enabled', '0');
