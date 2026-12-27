-- v1.2：用户等级 / 创始版、赞赏墙、AI 每日用量、牌例手动标签
-- 仅增量变更，保留现有用户/牌局/牌集数据

-- 用户等级：normal 普通注册用户 / vip 充值打赏用户；is_founder 创始版用户（享有 vip 权益 + 徽章）
ALTER TABLE users ADD COLUMN tier TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE users ADD COLUMN is_founder INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_users_tier ON users(tier);

-- 赞赏墙：首页弱化展示的支持者（头像、显示名、留言等均可在后台维护）
CREATE TABLE IF NOT EXISTS supporters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name TEXT NOT NULL,
  avatar_url TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  badge TEXT NOT NULL DEFAULT '赞赏牌友',
  amount_label TEXT NOT NULL DEFAULT '',
  is_visible INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 初始两位赞赏人（头像随仓库放在 public/supporters/；显示名按站点当前基准数据预设，后台仍可修改）
INSERT INTO supporters (display_name, avatar_url, message, badge, is_visible, sort_order) VALUES
  ('大师兄', '/supporters/support-1.jpg', '', '赞赏牌友', 1, 10),
  ('多变', '/supporters/support-2.jpg', '', '赞赏牌友', 1, 20);

-- AI 每日用量：按自然日（Asia/Shanghai）统计调用次数
-- scope = user（登录用户）/ guest（匿名 IP 哈希）/ global（全站兜底）
CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT NOT NULL,
  scope TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  feature TEXT NOT NULL,
  provider TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (day, scope, scope_key, feature, provider)
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_day ON ai_usage(day);

-- 牌例标签：手动打标使用，后续可扩展 AI 自动打标（board_tags.source）
CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '通用',
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS board_tags (
  board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'manual',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (board_id, tag_id)
);
CREATE INDEX IF NOT EXISTS idx_board_tags_tag ON board_tags(tag_id);
CREATE INDEX IF NOT EXISTS idx_board_tags_board ON board_tags(board_id);

-- 初始标签：无将后续进程、单套/多套牌叫牌、坐庄、首攻、防守
INSERT OR IGNORE INTO tags (slug, name, category, description, sort_order) VALUES
  ('nt-continuation', '无将后续进程', '叫牌', '无将开叫后的后续叫牌进程、约定与成局/满贯判断', 10),
  ('single-suit-bidding', '单套牌叫牌', '叫牌', '围绕单一长套的叫牌与进局/满贯判断', 20),
  ('multi-suit-bidding', '多套牌叫牌', '叫牌', '双套牌/多套牌型（如两套型、Michaels、Unusual NT 等）的叫牌', 30),
  ('declarer-play', '坐庄', '做庄', '庄家做庄路线、赢墩来源、桥路与时机', 40),
  ('opening-lead', '首攻', '防守', '首攻选择、首攻约定与首攻后的信号', 50),
  ('defense', '防守', '防守', '防守信号、垫牌与联手防守配合', 60);
