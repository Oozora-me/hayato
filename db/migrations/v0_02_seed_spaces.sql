-- 内置三个默认公开空间（幂等，不覆盖管理员后续修改）及旧数据归属补齐

INSERT OR IGNORE INTO spaces (slug, title, subtitle, description, is_public, sort_order) VALUES
  ('pro-events', '专业赛事空间', '国际与国内正式赛事牌谱', 'USBC、百慕大杯、威尼斯杯、Vanderbilt、Spingold 等公开赛事档案，以及正式线下赛事牌局。', 1, 0),
  ('oozora', 'Oozora空间', '个人整理、教学牌例与牌友上传', 'Oozora 整理的复盘牌例、教学牌局，以及牌友通过本地牌库上传分享的牌局。', 1, 1),
  ('hegong', '合工之家空间', '合肥工人文化宫桥牌活动', '合肥工人文化宫的桥牌活动、线下牌局与教学牌例。', 1, 2);

-- 合工之家 = 合肥工人文化宫：仅修正仍为旧默认文案的记录，不覆盖后台编辑
UPDATE spaces
SET subtitle = '合肥工人文化宫桥牌活动',
    description = '合肥工人文化宫的桥牌活动、线下牌局与教学牌例。'
WHERE slug = 'hegong'
  AND subtitle = '合工桥牌社群与线下活动'
  AND description = '合工大校友与桥牌社群的线下牌局、练习赛与教学牌例。';

-- 旧牌集归属空间：合工线下牌局 -> 合工之家；默认/牌友上传/个人牌集/教学 -> Oozora；其余 -> 专业赛事
UPDATE collections
SET space_id = (SELECT id FROM spaces WHERE slug = 'hegong')
WHERE space_id IS NULL AND (slug = 'jingkai-261220' OR slug LIKE 'jingkai-%');

UPDATE collections
SET space_id = (SELECT id FROM spaces WHERE slug = 'oozora')
WHERE space_id IS NULL AND (slug IN ('default', 'uploads') OR kind IN ('set', 'teaching'));

UPDATE collections
SET space_id = (SELECT id FROM spaces WHERE slug = 'pro-events')
WHERE space_id IS NULL;

-- 补齐旧牌集分类
UPDATE collections
SET category = CASE
  WHEN kind = 'teaching' THEN '教学牌例'
  WHEN kind = 'set' THEN '个人牌集'
  ELSE '经典赛事'
END
WHERE category = '';
