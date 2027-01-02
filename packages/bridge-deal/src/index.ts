import {
  cardRank, cardSuit, createRng, dealToPbn, emptyDeal, fullDeck, nextSeat, parseCard, SEATS, shuffle,
  type Card, type Deal, type Denom, type Hand, type Rng, type Seat, type Vulnerability,
} from '@hayato/bridge-core';
import {
  evaluate, handView, matches, type Constraint, type HandView, type Violation,
} from '@hayato/bridge-constraints';
import {
  dealWithSmartStack, inferSmartStack, prepareSmartStack, stackShape, type SmartStackSpec,
} from './smartstack';

export type { SmartStackSpec };
export { inferSmartStack } from './smartstack';
export type DDFilter = { seat: Seat; denom: Denom; min: number };

export interface DealSpec {
  dealer: Seat;
  vulnerability: Vulnerability;
  seats?: Partial<Record<Seat, Constraint>>;
  predeal?: string[];
  fixedCards?: Partial<Record<Card, Seat>>;
  seed: number | string;
  maxAttempts?: number;
  accept?: (deal: Deal) => boolean;
  smartStack?: SmartStackSpec;
  advanced?: { script?: string; dd?: DDFilter };
}

export interface DealResult {
  deal: Deal;
  seed: string;
  attempts: number;
}

export class DealSpecError extends Error {
  code: string;
  path: string;
  detail?: string;
  constructor(code: string, message: string, path = 'spec', detail?: string) {
    super(message);
    this.name = 'DealSpecError';
    this.code = code;
    this.path = path;
    this.detail = detail;
  }
}

export class DealUnsatisfiableError extends Error {
  code = 'DEAL_UNSATISFIABLE' as const;
  seed: string;
  attempts: number;
  hint: string[];
  constructor(seed: string, attempts: number, hint: string[]) {
    super(`约束过紧：${attempts} 次尝试内未发出满足条件的牌`);
    this.name = 'DealUnsatisfiableError';
    this.seed = seed;
    this.attempts = attempts;
    this.hint = hint;
  }
}

const VULNERABILITIES: Vulnerability[] = ['None', 'NS', 'EW', 'All'];
const DEFAULT_MAX_ATTEMPTS = 200_000;
const VALID_SEATS = new Set(['N', 'E', 'S', 'W']);

function normalizeSeed(seed: number | string, path = 'seed'): string {
  if (typeof seed === 'number') {
    if (!Number.isFinite(seed)) throw new DealSpecError('INVALID_SEED', 'seed 必须是有限数字或字符串', path);
    return String(seed);
  }
  if (typeof seed !== 'string') throw new DealSpecError('INVALID_SEED', 'seed 必须是数字或字符串', path);
  if (seed.length === 0 || seed.length > 128) throw new DealSpecError('INVALID_SEED', 'seed 长度须在 1..128', path);
  return seed;
}

/** 解析 predeal 条目（"N:SA SK SQ H7"） */
function parsePredeal(predeal: string[], path = 'predeal'): Record<Card, Seat> {
  const fixed: Record<string, Seat> = {};
  predeal.forEach((entry, i) => {
    const p = `${path}[${i}]`;
    if (typeof entry !== 'string') throw new DealSpecError('BAD_PREDEAL', 'predeal 条目必须是字符串', p);
    const idx = entry.indexOf(':');
    if (idx <= 0) throw new DealSpecError('BAD_PREDEAL', `predeal 条目缺少 "座位:" 前缀：${entry}`, p);
    const seatRaw = entry.slice(0, idx).trim().toUpperCase();
    if (!VALID_SEATS.has(seatRaw)) throw new DealSpecError('BAD_PREDEAL', `未知座位：${seatRaw}`, p);
    const seat = seatRaw as Seat;
    const rawTokens = entry.slice(idx + 1).trim().split(/\s+/).filter(Boolean);
    if (rawTokens.length === 0) throw new DealSpecError('BAD_PREDEAL', `predeal 条目没有牌张：${entry}`, p);
    // 兼容 Redeal 风格：N: - KQJT62 T9876 84（4 组 = ♠♥♦♣，- 为缺门）
    const redealStyle = rawTokens.length === 4 && rawTokens.every((t) => /^(-+|--+|[AKQJT2-9]+)$/i.test(t));
    const tokens: string[] = [];
    if (redealStyle) {
      const SUITS = ['S', 'H', 'D', 'C'] as const;
      rawTokens.forEach((grp, si) => {
        if (/^-+$/.test(grp)) return;
        for (const ch of grp.toUpperCase()) {
          if (ch === '1') continue; // 仅支持 T 作为 10；1 出现在 "10" 时忽略
          tokens.push(`${SUITS[si]}${ch}`);
        }
      });
    } else {
      tokens.push(...rawTokens);
    }
    for (const token of tokens) {
      const card = parseCard(token);
      if (!card) throw new DealSpecError('BAD_PREDEAL', `非法牌张：${token}`, p);
      if (fixed[card] !== undefined) throw new DealSpecError('BAD_PREDEAL', `牌张 ${card} 在 predeal 中重复出现`, p);
      fixed[card] = seat;
    }
  });
  return fixed as Record<Card, Seat>;
}

function mergeFixed(spec: DealSpec): { fixed: Partial<Record<Card, Seat>>; fixedCounts: Record<Seat, number> } {
  const fixed: Partial<Record<Card, Seat>> = {};
  const fixedCounts: Record<Seat, number> = { N: 0, E: 0, S: 0, W: 0 };
  for (const card of fullDeck()) {
    if (spec.fixedCards && card in spec.fixedCards) {
      const seat = spec.fixedCards[card];
      if (!seat || !VALID_SEATS.has(seat)) throw new DealSpecError('INVALID_SPEC', `fixedCards[${card}] 座位非法`, `fixedCards.${card}`);
      fixed[card] = seat;
    }
  }
  if (spec.predeal) {
    const parsed = parsePredeal(spec.predeal);
    for (const [card, seat] of Object.entries(parsed) as Array<[Card, Seat]>) {
      if (fixed[card] !== undefined && fixed[card] !== seat) {
        throw new DealSpecError('FIXED_CARD_CONFLICT', `牌张 ${card} 被固定给 ${fixed[card]} 与 ${seat}`, 'fixedCards');
      }
      fixed[card] = seat;
    }
  }
  for (const seat of SEATS) fixedCounts[seat] = 0;
  for (const seat of Object.values(fixed)) fixedCounts[seat] += 1;
  for (const seat of SEATS) {
    if (fixedCounts[seat] > 13) {
      throw new DealSpecError('TOO_MANY_FIXED_CARDS', `座位 ${seat} 固定了 ${fixedCounts[seat]} 张牌（最多 13 张）`, 'fixedCards');
    }
  }
  return { fixed, fixedCounts };
}

function validateSeatConstraint(constraint: unknown, seat: Seat): Constraint {
  if (!constraint || typeof constraint !== 'object') throw new DealSpecError('INVALID_SPEC', `seats.${seat} 必须是约束对象`, `seats.${seat}`);
  const c = constraint as Constraint;
  // 约束本身的结构校验由 constraints 包负责（首次求值会抛 ConstraintError）；这里只校验 kind 存在
  if (typeof (c as { kind?: unknown }).kind !== 'string') throw new DealSpecError('INVALID_SPEC', `seats.${seat} 缺少 kind`, `seats.${seat}`);
  return c;
}

/** 校验并规范化 DealSpec（不修改入参；失败抛 DealSpecError） */
export function validateDealSpec(input: unknown): DealSpec {
  if (!input || typeof input !== 'object') throw new DealSpecError('INVALID_SPEC', 'DealSpec 必须是对象');
  const raw = input as Record<string, unknown>;
  if (!VALID_SEATS.has(raw.dealer as string)) throw new DealSpecError('INVALID_SPEC', 'dealer 必须是 N/E/S/W', 'dealer');
  if (!VULNERABILITIES.includes(raw.vulnerability as Vulnerability)) {
    throw new DealSpecError('INVALID_SPEC', 'vulnerability 必须是 None/NS/EW/All', 'vulnerability');
  }
  const seed = normalizeSeed(raw.seed as number | string);
  let maxAttempts = DEFAULT_MAX_ATTEMPTS;
  if (raw.maxAttempts !== undefined) {
    if (!Number.isInteger(raw.maxAttempts) || (raw.maxAttempts as number) <= 0) {
      throw new DealSpecError('INVALID_MAX_ATTEMPTS', 'maxAttempts 必须是正整数', 'maxAttempts');
    }
    maxAttempts = raw.maxAttempts as number;
  }
  if ('preferBalanced' in raw) {
    throw new DealSpecError('INVALID_SPEC', 'preferBalanced 已移除：死配置不再接受（请用 seats 约束表达牌型）', 'preferBalanced');
  }
  if (raw.accept !== undefined && typeof raw.accept !== 'function') {
    throw new DealSpecError('INVALID_SPEC', 'accept 必须是函数', 'accept');
  }
  const seats: Partial<Record<Seat, Constraint>> = {};
  if (raw.seats !== undefined) {
    if (!raw.seats || typeof raw.seats !== 'object') throw new DealSpecError('INVALID_SPEC', 'seats 必须是对象', 'seats');
    for (const [seat, constraint] of Object.entries(raw.seats as Record<string, unknown>)) {
      if (!VALID_SEATS.has(seat)) throw new DealSpecError('INVALID_SPEC', `未知座位：${seat}`, `seats.${seat}`);
      if (constraint !== undefined) seats[seat as Seat] = validateSeatConstraint(constraint, seat as Seat);
    }
  }
  if (raw.predeal !== undefined && !Array.isArray(raw.predeal)) {
    throw new DealSpecError('BAD_PREDEAL', 'predeal 必须是字符串数组', 'predeal');
  }
  if (raw.fixedCards !== undefined && (typeof raw.fixedCards !== 'object' || raw.fixedCards === null)) {
    throw new DealSpecError('INVALID_SPEC', 'fixedCards 必须是对象', 'fixedCards');
  }
  if (raw.predeal) parsePredeal(raw.predeal as string[]);
  const spec: DealSpec = {
    dealer: raw.dealer as Seat,
    vulnerability: raw.vulnerability as Vulnerability,
    seed,
    maxAttempts,
  };
  if (Object.keys(seats).length > 0) spec.seats = seats;
  if (raw.predeal) spec.predeal = raw.predeal as string[];
  if (raw.fixedCards) spec.fixedCards = raw.fixedCards as Partial<Record<Card, Seat>>;
  if (raw.accept !== undefined) spec.accept = raw.accept as (deal: Deal) => boolean;
  if (raw.smartStack !== undefined) spec.smartStack = validateSmartStack(raw.smartStack);
  if (raw.advanced !== undefined) {
    const advanced = raw.advanced as DealSpec['advanced'];
    if (!advanced || typeof advanced !== 'object' || Array.isArray(advanced) ||
        Object.keys(advanced).some(k => k !== 'script' && k !== 'dd')) {
      throw new DealSpecError('INVALID_SPEC', '高级条件仅支持 script 和 dd', 'advanced');
    }
    const { script, dd } = advanced;
    if (script !== undefined && (typeof script !== 'string' || !script.trim() || script.length > 32768)) {
      throw new DealSpecError('INVALID_SPEC', '发牌脚本必须为 1–32768 个字符', 'advanced.script');
    }
    if (dd !== undefined && (!dd || !VALID_SEATS.has(dd.seat) || !['S', 'H', 'D', 'C', 'NT'].includes(dd.denom)
        || !Number.isInteger(dd.min) || dd.min < 0 || dd.min > 13)) {
      throw new DealSpecError('INVALID_SPEC', '双明手条件须指定座位、定约花色和 0–13 墩', 'advanced.dd');
    }
    if (script || dd) spec.advanced = { script, dd };
  }
  const { fixed } = mergeFixed(spec);
  spec.fixedCards = fixed;
  void normalizeSeed;
  return spec;
}

function validateSmartStack(input: unknown): SmartStackSpec {
  if (!input || typeof input !== 'object') throw new DealSpecError('INVALID_SPEC', 'smartStack 必须是对象', 'smartStack');
  const raw = input as Record<string, unknown>;
  if (!VALID_SEATS.has(raw.seat as string)) throw new DealSpecError('INVALID_SPEC', 'smartStack.seat 必须是 N/E/S/W', 'smartStack.seat');
  if (typeof raw.shape !== 'string' || !raw.shape.trim()) throw new DealSpecError('INVALID_SPEC', 'smartStack.shape 必须是非空字符串', 'smartStack.shape');
  try {
    stackShape(raw.shape);
  } catch (error) {
    throw new DealSpecError('INVALID_SPEC', error instanceof Error ? error.message : String(error), 'smartStack.shape');
  }
  const evaluator = raw.evaluator ?? 'hcp';
  if (evaluator !== 'hcp' && evaluator !== 'controls' && evaluator !== 'top3' &&
      !(Array.isArray(evaluator) && evaluator.length >= 1 && evaluator.length <= 13 &&
        evaluator.every(n => Number.isInteger(n) && n >= 0 && n <= 100))) {
    throw new DealSpecError('INVALID_SPEC', '求值器须为 hcp、controls、top3 或 A 到 2 的非负整数权重（每项 ≤100）', 'smartStack.evaluator');
  }
  const spec: SmartStackSpec = { seat: raw.seat as Seat, shape: raw.shape, evaluator };
  const limit = evaluator === 'hcp' ? 37 : evaluator === 'controls' || evaluator === 'top3' ? 12 : 1300;
  if (raw.min !== undefined) {
    if (!Number.isInteger(raw.min) || (raw.min as number) < 0 || (raw.min as number) > limit) {
      throw new DealSpecError('INVALID_SPEC', `smartStack.min 必须是 0..${limit} 的整数`, 'smartStack.min');
    }
    spec.min = raw.min as number;
  }
  if (raw.max !== undefined) {
    if (!Number.isInteger(raw.max) || (raw.max as number) < 0 || (raw.max as number) > limit) {
      throw new DealSpecError('INVALID_SPEC', `smartStack.max 必须是 0..${limit} 的整数`, 'smartStack.max');
    }
    spec.max = raw.max as number;
  }
  if (spec.min !== undefined && spec.max !== undefined && spec.min > spec.max) {
    throw new DealSpecError('INVALID_SPEC', 'smartStack.min 不能大于 max', 'smartStack');
  }
  return spec;
}

function buildSeatConstraints(spec: DealSpec, fixed: Partial<Record<Card, Seat>>): Partial<Record<Seat, Constraint>> {
  const out: Partial<Record<Seat, Constraint>> = {};
  for (const seat of SEATS) {
    const own: Constraint[] = [];
    if (spec.seats?.[seat]) own.push(spec.seats[seat]!);
    const fixedHere = (Object.entries(fixed) as Array<[Card, Seat]>).filter(([, s]) => s === seat).map(([card]) => card);
    if (fixedHere.length > 0) own.push({ kind: 'holds', cards: fixedHere, all: true });
    if (own.length === 0) continue;
    out[seat] = own.length === 1 ? own[0]! : { kind: 'and', of: own };
  }
  return out;
}

function dealFromPool(fixed: Partial<Record<Card, Seat>>, rng: Rng): Deal {
  const deal = emptyDeal();
  const counts: Record<Seat, number> = { N: 0, E: 0, S: 0, W: 0 };
  for (const [card, seat] of Object.entries(fixed) as Array<[Card, Seat]>) {
    deal[seat][cardSuit(card)].push(cardRank(card));
    counts[seat] += 1;
  }
  const rest = shuffle(rng, fullDeck().filter((card) => fixed[card] === undefined));
  let k = 0;
  for (const seat of SEATS) {
    while (counts[seat] < 13) {
      const card = rest[k++]!;
      deal[seat][cardSuit(card)].push(cardRank(card));
      counts[seat] += 1;
    }
    for (const suit of ['S', 'H', 'D', 'C'] as const) {
      deal[seat][suit].sort((a, b) => rankOrder(b) - rankOrder(a));
    }
  }
  return deal;
}
function rankOrder(rank: string): number {
  return 'AKQJT98765432'.indexOf(rank);
}

function makeViews(deal: Deal): Record<Seat, HandView> {
  return { N: handView(deal.N, 'N'), E: handView(deal.E, 'E'), S: handView(deal.S, 'S'), W: handView(deal.W, 'W') };
}

function seatPasses(constraint: Constraint, seat: Seat, views: Record<Seat, HandView>): boolean {
  const ctx = { seatViews: { N: views.N, E: views.E, S: views.S, W: views.W, self: views[seat], partner: views[opposite(seat)], lho: views[nextSeat(seat)], rho: views[nextSeat(seat, 3)] } };
  return matches(constraint, views[seat], ctx);
}
function opposite(seat: Seat): Seat {
  return nextSeat(seat, 2);
}

export function dealConstrained(specInput: DealSpec, opts?: { rng?: Rng; onAttempt?: (n: number) => void }): DealResult {
  const spec = validateDealSpec(specInput);
  if (spec.advanced) throw new DealSpecError('INVALID_SPEC', '脚本与双明手条件请使用异步 runDeals', 'advanced');
  const fixed = spec.fixedCards ?? {};
  const seatConstraints = buildSeatConstraints(spec, fixed);
  const seedStr = String(spec.seed);
  const root = opts?.rng ?? createRng(seedStr);
  const dealRng = root.fork('deal');
  const maxAttempts = spec.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const stack = resolveSmartStack(spec);
  let prepared: ReturnType<typeof prepareSmartStack> | null = null;
  if (stack) {
    try {
      const key = cacheKey(stack, fixed);
      prepared = smartStackCache.get(key) ?? prepareSmartStack(stack, fixed);
      smartStackCache.set(key, prepared);
      if (smartStackCache.size > 8) smartStackCache.delete(smartStackCache.keys().next().value!);
    } catch (error) {
      throw new DealUnsatisfiableError(seedStr, 0, [error instanceof Error ? error.message : String(error)]);
    }
  }
  for (let i = 0; i < maxAttempts; i += 1) {
    if (opts?.onAttempt && i % 256 === 0) opts.onAttempt(i);
    const rng = dealRng.fork(String(i));
    const deal = prepared && stack
      ? dealWithSmartStack(stack.seat, prepared.sample(rng), fixed, rng)
      : dealFromPool(fixed, rng);
    const views = makeViews(deal);
    let ok = true;
    for (const seat of SEATS) {
      const c = seatConstraints[seat];
      if (c && !seatPasses(c, seat, views)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (spec.accept && !spec.accept(deal)) continue;
    return { deal, seed: seedStr, attempts: i + 1 };
  }
  throw new DealUnsatisfiableError(seedStr, maxAttempts, explainDealFailure(spec, maxAttempts));
}

const smartStackCache = new Map<string, ReturnType<typeof prepareSmartStack>>();

function cacheKey(stack: SmartStackSpec, fixed: Partial<Record<Card, Seat>>): string {
  const cards = Object.entries(fixed).sort(([a], [b]) => a.localeCompare(b)).map(([card, seat]) => `${card}:${seat}`).join(',');
  return `${stack.seat}|${stack.shape}|${stack.evaluator ?? 'hcp'}|${stack.min ?? ''}|${stack.max ?? ''}|${cards}`;
}

function resolveSmartStack(spec: DealSpec): SmartStackSpec | null {
  if (spec.smartStack) return spec.smartStack;
  const found: SmartStackSpec[] = [];
  for (const seat of SEATS) {
    const inferred = inferSmartStack(spec.seats?.[seat] as never);
    if (!inferred) continue;
    try {
      if (stackShape(inferred.shape).members().length <= 80) found.push({ seat, ...inferred });
    } catch {
      // 非法 shape 留给后续约束求值报错
    }
  }
  return found.length === 1 ? found[0]! : null;
}

export function generateDeals(specInput: DealSpec, count: number, opts?: { startSeed?: string | number; onAttempt?: (n: number) => void }): DealResult[] {
  if (!Number.isInteger(count) || count < 0) throw new DealSpecError('INVALID_SPEC', 'count 必须是非负整数', 'count');
  const spec = validateDealSpec(specInput);
  const base = String(opts?.startSeed ?? spec.seed);
  const out: DealResult[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(dealConstrained({ ...spec, seed: `${base}#${i}` }, { onAttempt: opts?.onAttempt }));
  }
  return out;
}

function staticHints(spec: DealSpec): string[] {
  const hints: string[] = [];
  for (const seat of SEATS) {
    const c = spec.seats?.[seat];
    if (!c) continue;
    const hcp = collectRanges(c, 'hcp');
    for (const r of hcp) {
      if ((r.min ?? 0) > 37) hints.push(`座位 ${seat} 的 HCP 下限超过 37`);
      if (r.max !== undefined && r.max < 0) hints.push(`座位 ${seat} 的 HCP 上限小于 0`);
    }
    const lengths = collectSuitLengths(c);
    if (lengths.length >= 4) {
      const minSum = lengths.reduce((s, l) => s + (l.min ?? 0), 0);
      const maxSum = lengths.reduce((s, l) => s + (l.max ?? 13), 0);
      if (minSum > 13) hints.push(`座位 ${seat} 花色长度下限之和 ${minSum} 超过 13 张`);
      if (maxSum < 13) hints.push(`座位 ${seat} 花色长度上限之和 ${maxSum} 不足 13 张`);
    }
  }
  return hints;
}

function collectRanges(c: Constraint, kind: 'hcp'): Array<{ min?: number; max?: number }> {
  const out: Array<{ min?: number; max?: number }> = [];
  const walk = (n: Constraint) => {
    if (n.kind === 'hcp') out.push(n);
    else if (n.kind === 'and' || n.kind === 'or') n.of.forEach(walk);
    else if (n.kind === 'not') walk(n.of);
    void kind;
  };
  walk(c);
  return out;
}
function collectSuitLengths(c: Constraint): Array<{ suit: string; min?: number; max?: number }> {
  const out: Array<{ suit: string; min?: number; max?: number }> = [];
  const walk = (n: Constraint) => {
    if (n.kind === 'and') n.of.forEach(walk);
    else if (n.kind === 'suitLength') out.push(n);
  };
  walk(c);
  return out;
}

/** 诊断：为什么在给定尝试上限内发不出来（静态检查 + 失败率统计） */
export function explainDealFailure(specInput: DealSpec, attemptLimit = 5000): string[] {
  let spec: DealSpec;
  try {
    spec = validateDealSpec(specInput);
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
  const hints = staticHints(spec);
  const fixed = spec.fixedCards ?? {};
  const seatConstraints = buildSeatConstraints(spec, fixed);
  const seedStr = String(spec.seed);
  const dealRng = createRng(seedStr).fork('deal');
  const n = Math.min(Math.max(1, attemptLimit), 5000);
  const seatFailures: Record<Seat, number> = { N: 0, E: 0, S: 0, W: 0 };
  const reasonCounts = new Map<string, number>();
  let acceptFailures = 0;
  let passes = 0;
  for (let i = 0; i < n; i += 1) {
    const rng = dealRng.fork(String(i));
    const deal = dealFromPool(fixed, rng);
    const views = makeViews(deal);
    let firstFail: { seat: Seat; violations: Violation[] } | null = null;
    for (const seat of SEATS) {
      const c = seatConstraints[seat];
      if (!c) continue;
      const ctx = { seatViews: { N: views.N, E: views.E, S: views.S, W: views.W, self: views[seat], partner: views[opposite(seat)], lho: views[nextSeat(seat)], rho: views[nextSeat(seat, 3)] } };
      const res = evaluate(c, views[seat], ctx);
      if (!res.ok) {
        firstFail = { seat, violations: res.violations };
        break;
      }
    }
    if (firstFail) {
      seatFailures[firstFail.seat] += 1;
      const v = firstFail.violations[0];
      if (v) {
        const key = `座位 ${firstFail.seat}「${v.message}」`;
        reasonCounts.set(key, (reasonCounts.get(key) ?? 0) + 1);
      }
      continue;
    }
    if (spec.accept && !spec.accept(deal)) {
      acceptFailures += 1;
      continue;
    }
    passes += 1;
  }
  if (passes === 0) {
    const top = [...reasonCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    for (const [reason, count] of top) {
      hints.push(`最常见不满足：${reason}（${((count / n) * 100).toFixed(1)}% 的尝试失败）`);
    }
    if (acceptFailures > 0) hints.push(`约束本身可满足，但被 accept 后置条件过滤掉 ${acceptFailures} 次（${((acceptFailures / n) * 100).toFixed(1)}%）`);
    if (top.length === 0 && acceptFailures === 0) hints.push('在抽样尝试内未找到满足所有座位约束的牌，请放宽约束');
    hints.push('可尝试放宽 HCP 区间 / 减少同时约束的座位 / 检查牌型与花色长度是否矛盾');
  }
  return hints.slice(0, 5);
}

/** 给引擎仲裁采样用的适配器（结构兼容 bridge-engine 的 SamplerPort） */
export interface SamplerPort {
  sampleDeals(input: {
    fixedSeat: Seat;
    fixedHand: Hand;
    seatConstraints: Partial<Record<Seat, Constraint>>;
    count: number;
    seed: string | number;
  }): Deal[];
}

export function createSampler(): SamplerPort {
  return {
    sampleDeals(input) {
      const fixedCards: Partial<Record<Card, Seat>> = {};
      for (const suit of ['S', 'H', 'D', 'C'] as const) {
        for (const rank of input.fixedHand[suit]) fixedCards[`${suit}${rank}` as Card] = input.fixedSeat;
      }
      const seats: Partial<Record<Seat, Constraint>> = { ...input.seatConstraints };
      const spec: DealSpec = {
        dealer: 'N',
        vulnerability: 'None',
        seats,
        fixedCards,
        seed: String(input.seed),
      };
      const out: Deal[] = [];
      for (let i = 0; i < input.count; i += 1) {
        try {
          out.push(dealConstrained({ ...spec, seed: `${input.seed}#${i}` }).deal);
        } catch {
          // 单个子种子失败跳过（不抛）
        }
      }
      return out;
    },
  };
}

export function dealSummary(deal: Deal): string {
  return dealToPbn(deal);
}
