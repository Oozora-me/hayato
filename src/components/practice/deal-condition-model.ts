import { parseCard, SEATS, SUITS, type Card, type Seat, type Suit } from '@hayato/bridge-core';
import { C, Shape, describe as describeConstraint, type Constraint } from '@hayato/bridge-constraints';

export type EvaluatorKey =
  | 'hcp'
  | 'controls'
  | 'quickTricks'
  | 'ltc'
  | 'top3'
  | 'aces'
  | 'keycards'
  | 'distPoints'
  | 'lengthPoints'
  | 'ruleOf20'
  | 'ruleOf15'
  | 'ruleOf15s'
  | 'ruleOf26'
  | 'totalPoints'
  | 'suitHcp'
  | 'stoppers'
  | 'semiBalanced'
  | 'suitQuality'
  | 'losers'
  | 'newltc'
  | 'qp'
  | 'pt'
  | 'freakness'
  | 'l1'
  | 'l2'
  | 'l3'
  | 'l4'
  | 'custom';

export const EVALUATOR_OPTIONS: Array<{ value: EvaluatorKey | ''; label: string; suit?: boolean }> = [
  { value: '', label: '不限制' },
  { value: 'hcp', label: 'HCP', suit: true },
  { value: 'controls', label: '控制数（A=2，K=1）', suit: true },
  { value: 'quickTricks', label: '快速赢墩' },
  { value: 'ltc', label: '输张数（LTC）' },
  { value: 'top3', label: '顶三张点（A3 K2 Q1）' },
  { value: 'aces', label: 'A 数（关键张近似）' },
  { value: 'keycards', label: '关键张（4A + 将牌 K）', suit: true },
  { value: 'distPoints', label: '牌型点（缺3 单2 双1）' },
  { value: 'lengthPoints', label: '长度点（超 4 张每张 +1）' },
  { value: 'ruleOf20', label: '20 法则（HCP+2×最长套）' },
  { value: 'ruleOf15', label: '15 法则（HCP+最长套）' },
  { value: 'ruleOf15s', label: '15 法则·第四家（HCP+黑桃张数）' },
  { value: 'ruleOf26', label: '26 法则（HCP+两长套）' },
  { value: 'totalPoints', label: '总点（HCP+牌型点）' },
  { value: 'suitHcp', label: '单套 HCP', suit: true },
  { value: 'stoppers', label: '挡张（A / Kx / Qxx）', suit: true },
  { value: 'semiBalanced', label: '半均型' },
  { value: 'suitQuality', label: '套质量' },
  { value: 'losers', label: 'Redeal 输张', suit: true },
  { value: 'newltc', label: '新输张', suit: true },
  { value: 'qp', label: 'QP（A=3，K=2，Q=1）', suit: true },
  { value: 'pt', label: '打牌赢墩', suit: true },
  { value: 'freakness', label: '畸形度' },
  { value: 'l1', label: '最长套张数' },
  { value: 'l2', label: '第二长套张数' },
  { value: 'l3', label: '第三长套张数' },
  { value: 'l4', label: '最短套张数' },
  { value: 'custom', label: '自定义权重（如 4,3,2,1）', suit: true },
];

export const SUIT_EVALUATORS = new Set<EvaluatorKey>(['hcp', 'keycards', 'suitHcp', 'stoppers', 'top3', 'controls', 'custom', 'qp', 'losers', 'newltc', 'pt']);
export const REQUIRED_SUIT_EVALUATORS = new Set<EvaluatorKey>(['keycards', 'suitHcp', 'stoppers']);

export const SEAT_CN: Record<Seat, string> = { N: '北', E: '东', S: '南', W: '西' };
const SUIT_CN: Record<Suit, string> = { S: '黑桃', H: '红心', D: '方块', C: '梅花' };

export interface SuitRangeState {
  min: string;
  max: string;
}

export interface SeatConditionState {
  hcpMin: string;
  hcpMax: string;
  suits: Record<Suit, SuitRangeState>;
  shape: string;
  holds: string;
  holdsAll: boolean;
  evalName: EvaluatorKey | '';
  evalSuit: Suit | '';
  evalMin: string;
  evalMax: string;
  eval2Name: EvaluatorKey | '';
  eval2Suit: Suit | '';
  eval2Min: string;
  eval2Max: string;
  customWeights: string;
  customMin: string;
  customMax: string;
}

export interface DealConditionsState {
  seats: Record<Seat, SeatConditionState>;
  predeal: string;
  maxAttempts: string;
}

export interface BuiltDealConditions {
  seats: Partial<Record<Seat, Constraint>>;
  predeal: string[];
  maxAttempts?: number;
  errors: string[];
  summary: string[];
}

export function emptySeatCondition(): SeatConditionState {
  return {
    hcpMin: '',
    hcpMax: '',
    suits: {
      S: { min: '', max: '' },
      H: { min: '', max: '' },
      D: { min: '', max: '' },
      C: { min: '', max: '' },
    },
    shape: '',
    holds: '',
    holdsAll: true,
    evalName: '',
    evalSuit: '',
    evalMin: '',
    evalMax: '',
    eval2Name: '',
    eval2Suit: '',
    eval2Min: '',
    eval2Max: '',
    customWeights: '',
    customMin: '',
    customMax: '',
  };
}

export function emptyDealConditions(): DealConditionsState {
  return {
    seats: {
      N: emptySeatCondition(),
      E: emptySeatCondition(),
      S: emptySeatCondition(),
      W: emptySeatCondition(),
    },
    predeal: '',
    maxAttempts: '',
  };
}

export type PresetKey =
  | 'random'
  | 's-15-17-balanced'
  | 'n-15-17-balanced'
  | 's-12-14-balanced'
  | 's-20-21-balanced'
  | 'n-20-21-balanced'
  | 's-5332-balanced'
  | 's-1s-opening'
  | 's-1h-opening'
  | 'n-1s-opening'
  | 'n-1h-opening'
  | 's-1d-opening'
  | 's-1c-opening'
  | 's-weak-two-h'
  | 's-weak-two-s'
  | 's-1nt-response'
  | 's-two-over-one'
  | 'e-1s-overcall'
  | 'w-1h-overcall'
  | 'e-weak-two-d'
  | 'e-15-18-balanced'
  | 'w-six-spades'
  | 's-2c-strong'
  | 'n-2c-strong'
  | 's-strong-two-h'
  | 's-slam-interest'
  | 's-18-19-balanced'
  | 's-limit-raise-h'
  | 's-weak-raise-h'
  | 's-game-raise-s'
  | 's-negative-double'
  | 's-two-suited-sh'
  | 's-two-suited-minors'
  | 's-single-suited-s'
  | 's-seven-spades'
  | 's-shape-5431'
  | 's-shape-6421'
  | 's-void-spade'
  | 's-void-diamond'
  | 's-qp-8'
  | 's-losers-max-7'
  | 's-semibalanced'
  | 'custom';

export type PresetValue = Exclude<PresetKey, 'custom'>;

export interface PresetDef {
  value: PresetValue;
  label: string;
  hint: string;
}

export interface PresetCategory {
  id: string;
  label: string;
  presets: PresetDef[];
}

export const PRESET_CATEGORIES: PresetCategory[] = [
  {
    id: 'nt',
    label: '无将牌型',
    presets: [
      { value: 's-15-17-balanced', label: '南家 15-17 点均型', hint: '1NT 开叫' },
      { value: 'n-15-17-balanced', label: '北家 15-17 点均型', hint: '对家 1NT' },
      { value: 's-12-14-balanced', label: '南家 12-14 点均型', hint: '低限均型' },
      { value: 's-20-21-balanced', label: '南家 20-21 点均型', hint: '2NT 开叫' },
      { value: 'n-20-21-balanced', label: '北家 20-21 点均型', hint: '对家 2NT' },
      { value: 's-5332-balanced', label: '南家 15-17 点 5-3-3-2', hint: '含 5 张套均型' },
      { value: 's-18-19-balanced', label: '南家 18-19 点均型', hint: '邀叫 / 加叫' },
    ],
  },
  {
    id: 'opening',
    label: '开叫与应叫',
    presets: [
      { value: 's-1s-opening', label: '南家 12-21 点 5+ 黑桃', hint: '1♠ 开叫' },
      { value: 's-1h-opening', label: '南家 12-21 点 5+ 红心', hint: '1♥ 开叫' },
      { value: 'n-1s-opening', label: '北家 12-21 点 5+ 黑桃', hint: '1♠ 开叫' },
      { value: 'n-1h-opening', label: '北家 12-21 点 5+ 红心', hint: '1♥ 开叫' },
      { value: 's-1d-opening', label: '南家 12-21 点 5+ 方块', hint: '1♦ 开叫' },
      { value: 's-1c-opening', label: '南家 12-21 点 3+ 梅花', hint: '1♣ 开叫' },
      { value: 's-weak-two-h', label: '南家 6-10 点 6+ 红心', hint: '弱二开叫' },
      { value: 's-weak-two-s', label: '南家 6-10 点 6+ 黑桃', hint: '弱二开叫' },
      { value: 's-1nt-response', label: '南家 6-10 点 无 5 张高花', hint: '1NT 应叫' },
      { value: 's-two-over-one', label: '南家 13+ 点 5+ 红心', hint: '2/1 应叫' },
    ],
  },
  {
    id: 'contest',
    label: '争叫与防守',
    presets: [
      { value: 'e-1s-overcall', label: '东家 10-16 点 5+ 黑桃', hint: '1♠ 争叫' },
      { value: 'w-1h-overcall', label: '西家 10-16 点 5+ 红心', hint: '1♥ 争叫' },
      { value: 'e-weak-two-d', label: '东家 6-10 点 6+ 方块', hint: '弱二争叫' },
      { value: 'e-15-18-balanced', label: '东家 15-18 点均型', hint: '1NT 争叫' },
      { value: 'w-six-spades', label: '西家 6-10 点 6+ 黑桃', hint: '弱跳争叫' },
    ],
  },
  {
    id: 'strong',
    label: '强牌与满贯',
    presets: [
      { value: 's-2c-strong', label: '南家 22 点以上强牌', hint: '2♣ 强开叫' },
      { value: 'n-2c-strong', label: '北家 22 点以上强牌', hint: '2♣ 强开叫' },
      { value: 's-strong-two-h', label: '南家 16-21 点 5+ 红心', hint: '高限 1♥ 开叫' },
      { value: 's-slam-interest', label: '南家 15+ 点 控制数 5+', hint: '满贯试探' },
    ],
  },
  {
    id: 'raise',
    label: '加叫与配合',
    presets: [
      { value: 's-limit-raise-h', label: '南家 10-12 点 3+ 红心', hint: '限制性加叫' },
      { value: 's-weak-raise-h', label: '南家 5-9 点 3+ 红心', hint: '弱加叫' },
      { value: 's-game-raise-s', label: '南家 13+ 点 3+ 黑桃', hint: '进局加叫' },
      { value: 's-negative-double', label: '南家 8-11 点 4+ 黑桃 4+ 红心', hint: '负加倍' },
    ],
  },
  {
    id: 'shape',
    label: '畸形 / 牌型',
    presets: [
      { value: 's-two-suited-sh', label: '南家 黑桃+红心 5-5 双套', hint: '双套畸形牌' },
      { value: 's-two-suited-minors', label: '南家 方块+梅花 5-5 双套', hint: '低花双套' },
      { value: 's-single-suited-s', label: '南家 6+ 黑桃单套', hint: '长套牌' },
      { value: 's-seven-spades', label: '南家 7+ 黑桃', hint: '超长套 / 阻击' },
      { value: 's-shape-5431', label: '南家 5-4-3-1 牌型', hint: '典型畸形牌' },
      { value: 's-shape-6421', label: '南家 6-4-2-1 牌型', hint: '双套畸形牌' },
      { value: 's-void-spade', label: '南家 黑桃单缺', hint: '0-1 张黑桃' },
      { value: 's-void-diamond', label: '南家 方块缺门', hint: '0 张方块' },
    ],
  },
  {
    id: 'metrics',
    label: '手牌指标',
    presets: [
      { value: 's-qp-8', label: '南家 QP ≥ 8', hint: 'A=3 K=2 Q=1' },
      { value: 's-losers-max-7', label: '南家输张 ≤ 7', hint: 'Redeal losers' },
      { value: 's-semibalanced', label: '南家半均型', hint: '4333 / 4432 / 5332 / 5422' },
    ],
  },
];

export function filterPresets(query: string, categoryId: string): PresetDef[] {
  const q = query.trim().toLowerCase();
  const categories = categoryId === 'all' ? PRESET_CATEGORIES : PRESET_CATEGORIES.filter((c) => c.id === categoryId);
  return categories.flatMap((c) => c.presets).filter((p) => !q || `${p.label} ${p.hint} ${p.value}`.toLowerCase().includes(q));
}

export const CONDITION_PRESETS: PresetDef[] = PRESET_CATEGORIES.flatMap((c) => c.presets);

const BALANCED_SHAPE = '(4333)|(4432)|(5332)';

export function applyConditionPreset(preset: PresetValue): DealConditionsState {
  const state = emptyDealConditions();
  const s = state.seats.S;
  const n = state.seats.N;
  const e = state.seats.E;
  const w = state.seats.W;
  switch (preset) {
    case 'random':
      break;
    case 's-15-17-balanced':
      s.hcpMin = '15'; s.hcpMax = '17'; s.shape = BALANCED_SHAPE;
      break;
    case 'n-15-17-balanced':
      n.hcpMin = '15'; n.hcpMax = '17'; n.shape = BALANCED_SHAPE;
      break;
    case 's-12-14-balanced':
      s.hcpMin = '12'; s.hcpMax = '14'; s.shape = BALANCED_SHAPE;
      break;
    case 's-20-21-balanced':
      s.hcpMin = '20'; s.hcpMax = '21'; s.shape = BALANCED_SHAPE;
      break;
    case 'n-20-21-balanced':
      n.hcpMin = '20'; n.hcpMax = '21'; n.shape = BALANCED_SHAPE;
      break;
    case 's-5332-balanced':
      s.hcpMin = '15'; s.hcpMax = '17'; s.shape = '(5332)';
      break;
    case 's-18-19-balanced':
      s.hcpMin = '18'; s.hcpMax = '19'; s.shape = BALANCED_SHAPE;
      break;
    case 's-1s-opening':
      s.hcpMin = '12'; s.hcpMax = '21'; s.suits.S.min = '5';
      break;
    case 's-1h-opening':
      s.hcpMin = '12'; s.hcpMax = '21'; s.suits.H.min = '5';
      break;
    case 'n-1s-opening':
      n.hcpMin = '12'; n.hcpMax = '21'; n.suits.S.min = '5';
      break;
    case 'n-1h-opening':
      n.hcpMin = '12'; n.hcpMax = '21'; n.suits.H.min = '5';
      break;
    case 's-1d-opening':
      s.hcpMin = '12'; s.hcpMax = '21'; s.suits.D.min = '5';
      break;
    case 's-1c-opening':
      s.hcpMin = '12'; s.hcpMax = '21'; s.suits.C.min = '3';
      break;
    case 's-weak-two-h':
      s.hcpMin = '6'; s.hcpMax = '10'; s.suits.H.min = '6';
      break;
    case 's-weak-two-s':
      s.hcpMin = '6'; s.hcpMax = '10'; s.suits.S.min = '6';
      break;
    case 's-1nt-response':
      s.hcpMin = '6'; s.hcpMax = '10'; s.suits.S.max = '4'; s.suits.H.max = '4';
      break;
    case 's-two-over-one':
      s.hcpMin = '13'; s.hcpMax = '37'; s.suits.H.min = '5';
      break;
    case 'e-1s-overcall':
      e.hcpMin = '10'; e.hcpMax = '16'; e.suits.S.min = '5';
      break;
    case 'w-1h-overcall':
      w.hcpMin = '10'; w.hcpMax = '16'; w.suits.H.min = '5';
      break;
    case 'e-weak-two-d':
      e.hcpMin = '6'; e.hcpMax = '10'; e.suits.D.min = '6';
      break;
    case 'e-15-18-balanced':
      e.hcpMin = '15'; e.hcpMax = '18'; e.shape = '(4333)|(4432)';
      break;
    case 'w-six-spades':
      w.hcpMin = '6'; w.hcpMax = '10'; w.suits.S.min = '6';
      break;
    case 's-2c-strong':
      s.hcpMin = '22'; s.hcpMax = '37';
      break;
    case 'n-2c-strong':
      n.hcpMin = '22'; n.hcpMax = '37';
      break;
    case 's-strong-two-h':
      s.hcpMin = '16'; s.hcpMax = '21'; s.suits.H.min = '5';
      break;
    case 's-slam-interest':
      s.hcpMin = '15'; s.evalName = 'controls'; s.evalMin = '5';
      break;
    case 's-limit-raise-h':
      s.hcpMin = '10'; s.hcpMax = '12'; s.suits.H.min = '3';
      break;
    case 's-weak-raise-h':
      s.hcpMin = '5'; s.hcpMax = '9'; s.suits.H.min = '3';
      break;
    case 's-game-raise-s':
      s.hcpMin = '13'; s.suits.S.min = '3';
      break;
    case 's-negative-double':
      s.hcpMin = '8'; s.hcpMax = '11'; s.suits.S.min = '4'; s.suits.H.min = '4';
      break;
    case 's-two-suited-sh':
      s.suits.S.min = '5'; s.suits.H.min = '5';
      break;
    case 's-two-suited-minors':
      s.suits.D.min = '5'; s.suits.C.min = '5';
      break;
    case 's-single-suited-s':
      s.suits.S.min = '6';
      break;
    case 's-seven-spades':
      s.suits.S.min = '7';
      break;
    case 's-shape-5431':
      s.shape = '(5431)';
      break;
    case 's-shape-6421':
      s.shape = '(6421)';
      break;
    case 's-void-spade':
      s.suits.S.max = '1';
      break;
    case 's-void-diamond':
      s.suits.D.max = '0';
      break;
    case 's-qp-8':
      s.evalName = 'qp'; s.evalMin = '8';
      break;
    case 's-losers-max-7':
      s.evalName = 'losers'; s.evalMax = '7';
      break;
    case 's-semibalanced':
      s.shape = 'semibalanced';
      break;
    default:
      break;
  }
  return state;
}

interface ParsedRange {
  min?: number;
  max?: number;
}

function parseRange(
  minRaw: string,
  maxRaw: string,
  lo: number,
  hi: number,
  label: string,
  errors: string[],
): ParsedRange | undefined {
  const parseOne = (raw: string, side: 'min' | 'max'): number | undefined => {
    const text = raw.trim();
    if (!text) return undefined;
    if (!/^-?\d+$/.test(text)) {
      errors.push(`${label} 的${side === 'min' ? '下限' : '上限'}必须是整数：${text}`);
      return undefined;
    }
    const n = Number(text);
    if (n < lo || n > hi) {
      errors.push(`${label} 的${side === 'min' ? '下限' : '上限'}需在 ${lo}–${hi} 之间：${n}`);
      return undefined;
    }
    return n;
  };
  const before = errors.length;
  const min = parseOne(minRaw, 'min');
  const max = parseOne(maxRaw, 'max');
  if (errors.length > before) return undefined;
  if (min === undefined && max === undefined) return undefined;
  if (min !== undefined && max !== undefined && min > max) {
    errors.push(`${label} 下限 ${min} 大于上限 ${max}`);
    return undefined;
  }
  return { min, max };
}

function parseHolds(raw: string, seat: Seat, errors: string[]): Card[] {
  const tokens = raw
    .split(/[\s,，;；]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const cards: Card[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    const card = parseCard(token);
    if (!card) {
      errors.push(`${SEAT_CN[seat]}家必含牌「${token}」不是合法牌张（示例：SA、HK、ST 或 S10）`);
      continue;
    }
    if (seen.has(card)) continue;
    seen.add(card);
    cards.push(card);
  }
  return cards;
}

function parseShapeExpression(raw: string, seat: Seat, errors: string[]): Constraint | undefined {
  const parts = raw
    .split('|')
    .map((t) => t.trim())
    .filter(Boolean);
  if (parts.length === 0) return undefined;
  const shapes: Constraint[] = [];
  for (const part of parts) {
    try {
      Shape.from(part);
      shapes.push(C.shape(part));
    } catch (error) {
      errors.push(`${SEAT_CN[seat]}家牌型「${part}」非法：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (shapes.length === 0) return undefined;
  return shapes.length === 1 ? shapes[0]! : { kind: 'or', of: shapes };
}

function parsePredeal(raw: string, errors: string[]): string[] {
  const entries: string[] = [];
  const lines = raw.split(/\r?\n/);
  const assigned = new Map<string, Seat>();
  lines.forEach((line, index) => {
    const text = line.trim();
    if (!text) return;
    const m = /^([NESW])\s*[:：]\s*(.+)$/i.exec(text);
    if (!m) {
      errors.push(`预置牌第 ${index + 1} 行格式应为「座位: 牌张」，例如 N: SA SK SQ`);
      return;
    }
    const seat = m[1]!.toUpperCase() as Seat;
    const tokens = m[2]!
      .split(/[\s,，]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) {
      errors.push(`预置牌第 ${index + 1} 行没有牌张`);
      return;
    }
    const cards: Card[] = [];
    for (const token of tokens) {
      const card = parseCard(token);
      if (!card) {
        errors.push(`预置牌第 ${index + 1} 行「${token}」不是合法牌张`);
        continue;
      }
      const prev = assigned.get(card);
      if (prev !== undefined) {
        errors.push(`牌张 ${card} 被重复指定给 ${prev} 与 ${seat}`);
        continue;
      }
      assigned.set(card, seat);
      cards.push(card);
    }
    if (cards.length > 0) entries.push(`${seat}: ${cards.join(' ')}`);
  });
  return entries;
}

/** 把界面条件状态编译为 DealSpec 片段 + 校验错误 + 中文摘要 */
export function buildDealConditions(state: DealConditionsState): BuiltDealConditions {
  const errors: string[] = [];
  const seats: Partial<Record<Seat, Constraint>> = {};

  for (const seat of SEATS) {
    const s = state.seats[seat];
    const parts: Constraint[] = [];

    const hcp = parseRange(s.hcpMin, s.hcpMax, 0, 37, `${SEAT_CN[seat]}家 HCP`, errors);
    if (hcp) parts.push({ kind: 'hcp', ...hcp });

    for (const suit of SUITS) {
      const range = parseRange(
        s.suits[suit].min,
        s.suits[suit].max,
        0,
        13,
        `${SEAT_CN[seat]}家${SUIT_CN[suit]}张数`,
        errors,
      );
      if (range) parts.push({ kind: 'suitLength', suit, ...range });
    }

    const shape = parseShapeExpression(s.shape, seat, errors);
    if (shape) parts.push(shape);

    const holds = parseHolds(s.holds, seat, errors);
    if (holds.length > 0) parts.push(C.holds(holds, s.holdsAll));

    const pushEval = (name: EvaluatorKey | '', suit: Suit | '', min: string, max: string, weights?: string) => {
      if (!name) return;
      const option = EVALUATOR_OPTIONS.find((o) => o.value === name);
      const label = `${SEAT_CN[seat]}家「${option?.label ?? name}」`;
      const range = parseRange(min, max, -999, 999, label, errors);
      if (!range) {
        if (!min.trim() && !max.trim()) errors.push(`${label}已选择指标，请填写范围（至少下限或上限）`);
        return;
      }
      const args: Record<string, string> = {};
      const chosenSuit = suit || (REQUIRED_SUIT_EVALUATORS.has(name) ? 'S' : '');
      if (chosenSuit && SUIT_EVALUATORS.has(name)) args[name === 'keycards' ? 'trump' : 'suit'] = chosenSuit;
      if (name === 'custom') args.weights = (weights ?? '').trim() || '4,3,2,1';
      parts.push({ kind: 'eval', name, ...range, ...(Object.keys(args).length ? { args } : {}) });
    };
    pushEval(s.evalName, s.evalSuit, s.evalMin, s.evalMax, s.customWeights);
    pushEval(s.eval2Name, s.eval2Suit, s.eval2Min, s.eval2Max, s.customWeights);
    if (s.customWeights.trim() || s.customMin.trim() || s.customMax.trim()) {
      pushEval('custom', s.evalSuit, s.customMin, s.customMax, s.customWeights);
    }

    if (parts.length === 1) seats[seat] = parts[0]!;
    else if (parts.length > 1) seats[seat] = { kind: 'and', of: parts };
  }

  const predeal = parsePredeal(state.predeal, errors);

  let maxAttempts: number | undefined;
  const attemptsText = state.maxAttempts.trim();
  if (attemptsText) {
    if (!/^\d+$/.test(attemptsText) || Number(attemptsText) <= 0 || Number(attemptsText) > 2_000_000) {
      errors.push('最大尝试次数需为 1–2000000 的整数');
    } else {
      maxAttempts = Number(attemptsText);
    }
  }

  const summary: string[] = [];
  for (const seat of SEATS) {
    const c = seats[seat];
    if (c) summary.push(`${seat}（${SEAT_CN[seat]}）：${describeConstraint(c)}`);
  }
  for (const entry of predeal) {
    const idx = entry.indexOf(':');
    summary.push(`预置牌 ${entry.slice(0, idx)}：${entry.slice(idx + 1).trim()}`);
  }
  if (maxAttempts !== undefined) summary.push(`最大尝试次数：${maxAttempts}`);

  return { seats, predeal, maxAttempts, errors, summary };
}

export function buildDealScript(hooks: { accept: string; initial: string; do: string; final: string }): string | undefined {
  const accept = hooks.accept.trim();
  const initial = hooks.initial.trim();
  const run = hooks.do.trim();
  const final = hooks.final.trim();
  if (!accept && !initial && !run && !final) return undefined;
  if (accept && !initial && !run && !final) return `({accept: d => (${accept})})`;
  return `({initial(){${initial}},accept:d=>(${accept || 'true'}),do(d){${run}},final(n){${final}}})`;
}
