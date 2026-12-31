/** 牌例标签：与 db/migrations/v1_03 初始化数据保持一致，供本地牌库等离线场景兜底使用 */
export interface BoardTagOption {
  slug: string;
  name: string;
  category: string;
  description?: string;
}

export const DEFAULT_BOARD_TAGS: BoardTagOption[] = [
  { slug: 'nt-continuation', name: '无将后续进程', category: '叫牌', description: '无将开叫后的后续叫牌进程、约定与成局/满贯判断' },
  { slug: 'single-suit-bidding', name: '单套牌叫牌', category: '叫牌', description: '围绕单一长套的叫牌与进局/满贯判断' },
  { slug: 'multi-suit-bidding', name: '多套牌叫牌', category: '叫牌', description: '双套牌/多套牌型（如两套型、Michaels、Unusual NT 等）的叫牌' },
  { slug: 'declarer-play', name: '坐庄', category: '做庄', description: '庄家做庄路线、赢墩来源、桥路与时机' },
  { slug: 'opening-lead', name: '首攻', category: '防守', description: '首攻选择、首攻约定与首攻后的信号' },
  { slug: 'defense', name: '防守', category: '防守', description: '防守信号、垫牌与联手防守配合' },
  { slug: 'practice', name: '练习场', category: '练习', description: '练习场保存的牌局（自动打标）' },
];
