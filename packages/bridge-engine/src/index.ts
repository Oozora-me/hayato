import {
  auctionState, bidRank, cardRank, cardSuit, createRng, deriveContract, fullDeck, handCards, impsForDiff, legalCalls,
  parseBid, partnerOf, scoreContract, shuffle, sideOf, sortSuitRanks, IllegalCallError,
  type Call, type Card, type Contract, type Deal, type Hand, type Seat, type Side, type Suit, type Vulnerability,
} from '@hayato/bridge-core';
import {
  describe as describeConstraint, evaluate, handView, negate, scoreSoft,
  DEFAULT_SOFT_WEIGHTS, type Constraint, type EvalContext, type SoftWeights, type Violation,
} from '@hayato/bridge-constraints';
import {
  AmbiguousContextError, computeCallFacts, evaluateWhen, passBlockedByForce, resolveContext,
  type CallFacts, type EstablishSpec, type LoadedSystem, type RuleAction, type SideState,
} from '@hayato/bridge-system';
import { inferCallSemantics, semanticKeycardReply, type CallSemantics } from './semantics';
import { generateNaturalFallbacks } from './fallbacks';
export { inferCallSemantics, semanticKeycardReply } from './semantics';
export type { CallSemantics } from './semantics';

export interface FastPathConfig {
  fullMatch: number;
  fastThreshold: number;
  candidateFloor: number;
  /** 软拟合未达 fastThreshold 时是否降级选择最高软分候选（false 则回退 fallback Pass） */
  degradeToSoft: boolean;
}
export interface ArbitrationConfig {
  enabled: boolean;
  marginTrigger: number;
  minCandidates: number;
  maxCandidates: number;
  samplesPerCandidate: number;
  gainStderrMultiplier: number;
  minGainImps: number;
  timeoutMs: number;
}
export interface EngineConfig {
  softWeights: SoftWeights;
  fastPath: FastPathConfig;
  arbitration: ArbitrationConfig;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  softWeights: { ...DEFAULT_SOFT_WEIGHTS },
  fastPath: { fullMatch: 1.0, fastThreshold: 0.9, candidateFloor: 0.25, degradeToSoft: true },
  arbitration: {
    enabled: true,
    marginTrigger: 0.25,
    minCandidates: 2,
    maxCandidates: 4,
    samplesPerCandidate: 24,
    gainStderrMultiplier: 1.5,
    minGainImps: 0.4,
    timeoutMs: 1500,
  },
};

export function mergeEngineConfig(...partials: Array<Partial<EngineConfig> | undefined>): EngineConfig {
  const out: EngineConfig = {
    softWeights: { ...DEFAULT_ENGINE_CONFIG.softWeights },
    fastPath: { ...DEFAULT_ENGINE_CONFIG.fastPath },
    arbitration: { ...DEFAULT_ENGINE_CONFIG.arbitration },
  };
  for (const p of partials) {
    if (!p) continue;
    if (p.softWeights) Object.assign(out.softWeights, p.softWeights);
    if (p.fastPath) Object.assign(out.fastPath, p.fastPath);
    if (p.arbitration) Object.assign(out.arbitration, p.arbitration);
  }
  return out;
}

export type CallMode = 'hard' | 'soft' | 'arbitrated' | 'semantic' | 'fallback' | 'undiscussed' | 'user';
export type DecisionSource = 'rule' | 'user' | 'fallback' | 'llm';

export interface ConstraintEntry {
  constraint: Constraint;
  source: 'rule' | 'derived' | 'natural';
  ruleId?: string;
  callIndex: number;
  strength?: 'strong' | 'soft';
  text?: string;
}
export interface SeatKnowledge {
  seat: Seat;
  shows: ConstraintEntry[];
  denies: ConstraintEntry[];
  establishes: EstablishState;
}
export interface ConstraintContext {
  bySeat: Record<Seat, SeatKnowledge>;
}
export interface InferenceDelta {
  added: ConstraintEntry[];
  derivedDenies: Array<{ fromRule: string; showRule: string; constraint: Constraint; strength: 'strong' | 'soft' }>;
  seatSummary: ReadonlyArray<{ seat: Seat; shows: number; denies: number }>;
}
export interface EstablishState {
  forcing: 'none' | 'one_round' | 'game';
  gameForce: boolean;
  agreedSuit?: 'S' | 'H' | 'D' | 'C';
  asking?: { convention: string; by: Seat; startCallIndex: number } | null;
  answered?: { convention: string; callIndex: number } | null;
}
export interface ArbitrationCandidate {
  call: Call;
  meanImp: number;
  stderr: number;
}
export interface ArbitrationTrace {
  trigger: string;
  candidates: ArbitrationCandidate[];
  fastPathWinner: Call;
  chosen: Call;
  samples: number;
  seed: string;
  degraded: boolean;
  overturned: boolean;
  elapsedMs: number;
}
export interface CandidateTrace {
  call: Call;
  ruleId: string | null;
  ruleIds?: string[];
  origin: 'rule' | 'fallback';
  priority: number;
  status: 'selected' | 'excluded' | 'near-miss' | 'losing-arbitration';
  hardMatch: boolean;
  softScore?: number;
  exclusion?: {
    stage: 'legality' | 'action' | 'when' | 'requires' | 'priority' | 'arbitration' | 'undiscussed';
    reason: string;
    violations?: Violation[];
  };
  isFallback?: boolean;
  /** 动作规则未解析/被 when 排除时的占位候选（不能当作真实叫品） */
  placeholder?: boolean;
}
export interface BidRequest {
  system: LoadedSystem;
  config?: Partial<EngineConfig>;
  auction: readonly Call[];
  dealer: Seat;
  vulnerability: Vulnerability;
  seat: Seat;
  hand: Hand;
  knowledge: ConstraintContext;
  mode?: 'normal' | 'user-override';
}
export interface CallDecision {
  seat: Seat;
  call: Call;
  mode: CallMode;
  ruleId: string | null;
  ruleIds?: string[];
  explain: string;
  alert: { required: boolean; text?: string } | null;
  establishes: EstablishState;
  candidates: CandidateTrace[];
  inference: InferenceDelta;
  arbitration?: ArbitrationTrace;
  /** 规则未覆盖时由通用语义推断层给出的含义（4NT 关键张问叫等） */
  semanticInference?: { category: string; text: string };
  modeDetail?: { degraded?: boolean; gap?: string; undiscussed?: true };
  config: EngineConfig;
  source: DecisionSource;
}

export class NoMatchError extends Error {
  code = 'NO_MATCH' as const;
  nodeKey: string | null;
  seat: Seat;
  auction: Call[];
  constructor(message: string, info: { nodeKey: string | null; seat: Seat; auction: Call[] }) {
    super(message);
    this.name = 'NoMatchError';
    this.nodeKey = info.nodeKey;
    this.seat = info.seat;
    this.auction = info.auction;
  }
}
export class SystemConflictError extends Error {
  code = 'SYSTEM_CONFLICT' as const;
  nodeKey: string;
  ruleIds: string[];
  constructor(message: string, nodeKey: string, ruleIds: string[]) {
    super(message);
    this.name = 'SystemConflictError';
    this.nodeKey = nodeKey;
    this.ruleIds = ruleIds;
  }
}
export class IllegalTurnError extends Error {
  code = 'ILLEGAL_TURN' as const;
}

export interface SolverPort {
  ddTable(deal: Deal, dealer: Seat, vulnerability: Vulnerability): Promise<{ tricks: Record<string, Record<string, number>> }>;
}
export interface SamplerPort {
  sampleDeals(input: { fixedSeat: Seat; fixedHand: Hand; seatConstraints: Partial<Record<Seat, Constraint>>; count: number; seed: string | number }): Deal[];
}
export interface Clock {
  now(): number;
}

export function emptyKnowledge(): ConstraintContext {
  const mk = (seat: Seat): SeatKnowledge => ({ seat, shows: [], denies: [], establishes: { forcing: 'none', gameForce: false, agreedSuit: undefined, asking: null } });
  return { bySeat: { N: mk('N'), E: mk('E'), S: mk('S'), W: mk('W') } };
}
function cloneKnowledge(k: ConstraintContext): ConstraintContext {
  const out = emptyKnowledge();
  for (const seat of ['N', 'E', 'S', 'W'] as Seat[]) {
    const src = k.bySeat[seat];
    out.bySeat[seat] = {
      seat,
      shows: src.shows.map((e) => ({ ...e })),
      denies: src.denies.map((e) => ({ ...e })),
      establishes: { ...src.establishes, asking: src.establishes.asking ? { ...src.establishes.asking } : null },
    };
  }
  return out;
}

function describeCall(call: Call): string {
  if (call === 'P') return 'Pass';
  if (call === 'X') return '加倍';
  if (call === 'XX') return '再加倍';
  const bid = parseBid(call);
  if (!bid) return call;
  const sym: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣', NT: 'NT' };
  return `${bid.level}${sym[bid.denom]}`;
}

function describeCallShort(call: Call): string {
  return call === 'P' ? 'P' : call === 'X' ? 'X' : call === 'XX' ? 'XX' : call;
}

function mergeEstablishes(prev: EstablishState, spec: EstablishSpec | undefined, seat: Seat, call: Call, callIndex: number): EstablishState {
  const next: EstablishState = {
    ...prev,
    asking: prev.asking ? { ...prev.asking } : null,
    ...(prev.answered ? { answered: { ...prev.answered } } : {}),
  };
  if (!next.agreedSuit) delete next.agreedSuit;
  // 问叫方再次叫牌（且不是新的问叫）→ 旧问叫失效，避免伙伴反复当作“待答叫”
  if (prev.asking && prev.asking.by === seat && !spec?.asking) next.asking = null;
  if (!spec) return next;
  if (spec.forcing) next.forcing = spec.forcing;
  if (spec.gameForce !== undefined) next.gameForce = spec.gameForce || next.forcing === 'game';
  if (spec.forcing === 'game') next.gameForce = true;
  if (spec.agreedSuit) {
    if (spec.agreedSuit === 'bid') {
      const bid = parseBid(call);
      if (bid && bid.denom !== 'NT') next.agreedSuit = bid.denom;
    } else {
      next.agreedSuit = spec.agreedSuit;
    }
  }
  if (spec.asking) next.asking = { convention: spec.asking, by: seat, startCallIndex: callIndex };
  if (spec.answers) {
    next.answered = { convention: spec.answers, callIndex };
    if (next.asking && next.asking.convention === spec.answers) next.asking = null;
  }
  return next;
}

function checkConventionEnabled(ruleConvention: string | undefined, system: LoadedSystem): { ok: boolean; reason?: string } {
  if (ruleConvention && !system.isConventionEnabled(ruleConvention)) {
    return { ok: false, reason: `约定叫 ${ruleConvention} 未启用` };
  }
  return { ok: true };
}

/** 叫品对同伴公开的含义：优先 shows，否则用体系 requires。同伴看不见叫牌人手牌，不能改用实际牌。 */
function announcedOf(rule: { shows?: Constraint; requires?: Constraint }): Constraint | undefined {
  return rule.shows ?? rule.requires;
}

function explainOf(rule: { explain?: string; shows?: Constraint; requires?: Constraint; denies?: Array<{ constraint?: Constraint }> }, call: Call, facts: CallFacts, system: LoadedSystem): string {
  let text = rule.explain ?? '';
  const announced = announcedOf(rule);
  const showsText = announced ? describeConstraint(announced, { refs: system.doc.namedConstraints }) : '';
  const deniesText = (rule.denies ?? [])
    .map((d) => (d.constraint ? describeConstraint(d.constraint, { refs: system.doc.namedConstraints }) : ''))
    .filter(Boolean)
    .join('；');
  const bid = parseBid(call);
  text = text
    .replace(/\{call\}/g, describeCall(call))
    .replace(/\{suit\}/g, bid ? bid.denom : 'none')
    .replace(/\{level\}/g, bid ? String(bid.level) : '')
    .replace(/\{shows\}/g, showsText)
    .replace(/\{denies\}/g, deniesText)
    .replace(/\{partner_suit\}/g, facts.partner_suit ?? 'none');
  if (!text) {
    const parts = [describeCall(call)];
    if (showsText) parts.push(showsText);
    if (deniesText) parts.push(`否认 ${deniesText}`);
    text = parts.join('：');
  }
  return text;
}

function evalCtx(system: LoadedSystem, config: EngineConfig): EvalContext {
  return { refs: system.doc.namedConstraints, weights: config.softWeights };
}

export type ActionResolution = { ok: true; call: Call } | { ok: false; reason: string };

function lowestLegalBid(legal: readonly Call[], suit: string): Call | null {
  let best: { call: Call; rank: number } | null = null;
  for (const c of legal) {
    const bid = parseBid(c);
    if (!bid || bid.denom !== suit) continue;
    const rank = bidRank(c);
    if (rank === null) continue;
    if (!best || rank < best.rank) best = { call: c, rank };
  }
  return best?.call ?? null;
}

function lowestLegalBidAtLevel(legal: readonly Call[], suit: string, level: number): Call | null {
  const want = `${level}${suit}` as Call;
  return legal.includes(want) ? want : null;
}

/** 上下文动作解析（08 §3.3）：失败返回排除原因（不抛异常） */
export function resolveAction(action: RuleAction, input: { legal: readonly Call[]; facts: CallFacts }): ActionResolution {
  const { legal, facts } = input;
  const targetSuit = (t: 'partner_suit' | 'my_suit' | 'agreed_suit'): string => {
    if (t === 'agreed_suit') {
      if (facts.agreed_suit && facts.agreed_suit !== 'none') return facts.agreed_suit;
      if (facts.partner_suit && facts.partner_suit !== 'none') return facts.partner_suit;
      return facts.my_suit && facts.my_suit !== 'none' ? facts.my_suit : '';
    }
    if (t === 'partner_suit') return facts.partner_suit && facts.partner_suit !== 'none' ? facts.partner_suit : '';
    return facts.my_suit && facts.my_suit !== 'none' ? facts.my_suit : '';
  };
  const pick = (suit: string, level?: number): ActionResolution => {
    if (!suit) return { ok: false, reason: 'action 没有可用的目标花色' };
    const call = level !== undefined ? lowestLegalBidAtLevel(legal, suit, level) : lowestLegalBid(legal, suit);
    if (!call) return { ok: false, reason: `action 目标花色 ${suit}${level ? `（${level} 阶）` : ''} 没有合法叫品` };
    return { ok: true, call };
  };
  if (action.kind === 'raise') {
    let suit = action.target ? targetSuit(action.target) : '';
    if (!suit) {
      for (const t of ['agreed_suit', 'partner_suit', 'my_suit'] as const) {
        suit = targetSuit(t);
        if (suit) break;
      }
    }
    return pick(suit, action.level);
  }
  if (action.kind === 'cue') {
    const suit = facts.opp_suit && facts.opp_suit !== 'none' ? facts.opp_suit : '';
    if (!suit) return { ok: false, reason: '对手没有可扣叫的花色' };
    return pick(suit);
  }
  if (action.kind === 'bid') {
    const raw = action.suit;
    if (raw === 'unbid') {
      const suits = facts.unbid_suits ?? [];
      let best: { call: Call; rank: number } | null = null;
      for (const s of suits) {
        const call = action.level !== undefined ? lowestLegalBidAtLevel(legal, s, action.level) : lowestLegalBid(legal, s);
        if (!call) continue;
        const rank = bidRank(call);
        if (rank === null) continue;
        if (!best || rank < best.rank) best = { call, rank };
      }
      if (!best) return { ok: false, reason: '没有可叫的未叫花色' };
      return { ok: true, call: best.call };
    }
    if (raw === 'cue') {
      const suit = facts.opp_suit && facts.opp_suit !== 'none' ? facts.opp_suit : '';
      if (!suit) return { ok: false, reason: '对手没有可扣叫的花色' };
      return pick(suit, action.level);
    }
    if (raw === 'partner_suit' || raw === 'my_suit' || raw === 'agreed_suit') return pick(targetSuit(raw), action.level);
    if (raw === 'NT') return pick('NT', action.level);
    return pick(raw, action.level);
  }
  if (action.kind === 'cheapest') {
    const strains = action.strains && action.strains.length > 0 ? action.strains : (['S', 'H', 'D', 'C'] as const);
    const minLevel = action.minLevel ?? 1;
    let best: { call: Call; rank: number } | null = null;
    for (const s of strains) {
      for (const c of legal) {
        const bid = parseBid(c);
        if (!bid || bid.denom !== s || bid.level < minLevel) continue;
        const rank = bidRank(c);
        if (rank === null) continue;
        if (!best || rank < best.rank) best = { call: c, rank };
      }
    }
    if (!best) return { ok: false, reason: '没有满足条件的合法最便宜叫品' };
    return { ok: true, call: best.call };
  }
  return { ok: false, reason: '未知 action' };
}

/** 从已有推理知识（shows/establishes）推导本方 sideState，使 gameForce/forcing/agreed_suit 事实在后续叫牌可用 */
export function sideStateOf(seat: Seat, knowledge: ConstraintContext): SideState {
  const mine = knowledge.bySeat[seat]?.establishes;
  const part = knowledge.bySeat[partnerOf(seat)]?.establishes;
  const forcing: SideState['forcing'] = part?.forcing === 'game' || mine?.forcing === 'game'
    ? 'game'
    : part?.forcing === 'one_round' || mine?.forcing === 'one_round'
      ? 'one_round'
      : 'none';
  const gameForce = Boolean(part?.gameForce || mine?.gameForce || forcing === 'game');
  const agreed = part?.agreedSuit ?? mine?.agreedSuit ?? null;
  // 伙伴发起问叫、且我尚未在本次问叫之后作出答叫 → 待答叫
  const partAsk = part?.asking ?? null;
  const answeredAfterAsk = Boolean(
    partAsk && mine?.answered && mine.answered.convention === partAsk.convention && mine.answered.callIndex > partAsk.startCallIndex,
  );
  const askingPending = Boolean(partAsk) && !answeredAfterAsk;
  const asking = askingPending ? partAsk!.convention : undefined;
  return { forcing, gameForce, askingPending, ...(asking ? { asking } : {}), agreedSuit: agreed };
}

const REPLAY_HAND: Hand = { S: ['A', 'K', 'Q', 'J'], H: ['T', '9', '8', '7'], D: ['6', '5', '4'], C: ['3', '2'] };

function isBlankKnowledge(knowledge: ConstraintContext): boolean {
  for (const seat of ['N', 'E', 'S', 'W'] as Seat[]) {
    const sk = knowledge.bySeat[seat];
    if (!sk) continue;
    if (sk.shows.length > 0 || sk.denies.length > 0) return false;
    const est = sk.establishes;
    if (est.forcing !== 'none' || est.gameForce || est.agreedSuit || est.asking || est.answered) return false;
  }
  return true;
}

/** 按体系公开含义回放已发生叫品，恢复逼叫/配合/问叫；同伴看不见手牌，解释不依赖实际牌。 */
export function knowledgeFromAuction(
  system: LoadedSystem,
  auction: readonly Call[],
  dealer: Seat,
  vulnerability: Vulnerability,
): ConstraintContext {
  let knowledge = emptyKnowledge();
  const dummyDeal: Deal = { N: REPLAY_HAND, E: REPLAY_HAND, S: REPLAY_HAND, W: REPLAY_HAND };
  const input: SessionInput = {
    system, deal: dummyDeal, dealer, vulnerability, userSeat: null, mode: 'selfplay', seed: 'auction-replay',
  };
  for (let i = 0; i < auction.length; i += 1) {
    const prefix = auction.slice(0, i);
    const seat = auctionState(prefix, dealer).turn;
    const decision = buildUserDecision(input, system, prefix, seat, auction[i]!, knowledge);
    knowledge = applyInference(knowledge, decision);
  }
  return knowledge;
}

export function chooseBid(req: BidRequest): CallDecision {
  const system = req.system;
  const config = mergeEngineConfig(DEFAULT_ENGINE_CONFIG, req.config);
  const state = auctionState(req.auction, req.dealer);
  if (state.ended) throw new IllegalTurnError('叫牌已结束');
  if (state.turn !== req.seat) throw new IllegalTurnError(`当前轮到 ${state.turn}，不是 ${req.seat}`);
  const legal = legalCalls(req.auction, req.seat);
  const view = handView(req.hand, req.seat);
  const evalContext = evalCtx(system, config);
  const knowledge = req.auction.length > 0 && isBlankKnowledge(req.knowledge)
    ? knowledgeFromAuction(system, req.auction, req.dealer, req.vulnerability)
    : req.knowledge;
  const sideState = sideStateOf(req.seat, knowledge);

  let ctx;
  try {
    ctx = resolveContext(system, req.auction, req.dealer, req.seat, { sideState });
  } catch (error) {
    if (error instanceof AmbiguousContextError) throw new SystemConflictError(`情境冲突：${error.stateIds.join(', ')}`, error.stateIds.join(','), []);
    throw error;
  }
  const facts: CallFacts = ctx?.facts ?? computeCallFacts({ auction: req.auction, dealer: req.dealer, seat: req.seat, system, sideState });

  const candidates: CandidateTrace[] = [];
  interface Evaluated {
    ruleId: string;
    priority: number;
    call: Call;
    rule: NonNullable<ReturnType<LoadedSystem['rulesById']['get']>>['rule'];
    whenOk: boolean;
    hard: boolean;
    softScore?: number;
    softWorst?: Violation | null;
    whenReason?: string;
    violations?: Violation[];
    excluded?: CandidateTrace['exclusion'];
  }
  const evaluated: Evaluated[] = [];
  const legalSet = new Set<Call>(legal);
  const rules = ctx?.state.state.rules ?? [];
  for (const rule of rules) {
    const priority = rule.priority ?? 0;
    const placeholderCall: Call = rule.call ?? 'P';
    const conv = checkConventionEnabled(rule.convention, system);
    let whenOk = conv.ok;
    let whenReason = conv.reason;
    if (whenOk) {
      const wr = evaluateWhen(rule.when, facts, { isConventionEnabled: system.isConventionEnabled, config: system.config });
      whenOk = wr.ok;
      whenReason = wr.reason;
    }
    if (!whenOk) {
      evaluated.push({ ruleId: rule.id, priority, call: placeholderCall, rule, whenOk: false, hard: false, whenReason });
      candidates.push({
        call: placeholderCall, ruleId: rule.id, origin: 'rule', priority,
        status: 'excluded', hardMatch: false,
        ...(rule.call ? {} : { placeholder: true }),
        exclusion: { stage: 'when', reason: whenReason ?? 'when 条件不满足' },
      });
      continue;
    }
    let call: Call;
    if (rule.call) {
      call = rule.call;
    } else if (rule.action) {
      const resolved = resolveAction(rule.action, { legal, facts });
      if (!resolved.ok) {
        candidates.push({
          call: 'P', ruleId: rule.id, origin: 'rule', priority,
          status: 'excluded', hardMatch: false, placeholder: true,
          exclusion: { stage: 'action', reason: resolved.reason },
        });
        continue;
      }
      call = resolved.call;
    } else {
      candidates.push({
        call: 'P', ruleId: rule.id, origin: 'rule', priority,
        status: 'excluded', hardMatch: false, placeholder: true,
        exclusion: { stage: 'action', reason: '规则既没有 call 也没有 action' },
      });
      continue;
    }
    if (!legalSet.has(call)) {
      candidates.push({
        call, ruleId: rule.id, origin: 'rule', priority,
        status: 'excluded', hardMatch: false,
        exclusion: { stage: 'legality', reason: `规则叫品 ${call} 低于当前最高叫，非法已过滤` },
      });
      continue;
    }
    let hard = true;
    let violations: Violation[] = [];
    if (rule.requires) {
      const r = evaluate(rule.requires, view, evalContext);
      hard = r.ok;
      violations = r.violations;
    }
    const item: Evaluated = { ruleId: rule.id, priority, call, rule, whenOk: true, hard };
    if (!hard) {
      const s = scoreSoft(rule.requires!, view, evalContext);
      item.softScore = s.score;
      item.softWorst = s.worst;
      item.violations = violations;
    }
    evaluated.push(item);
    if (hard) {
      candidates.push({ call, ruleId: rule.id, origin: 'rule', priority, status: 'excluded', hardMatch: true });
    } else {
      const floor = config.fastPath.candidateFloor;
      const score = item.softScore ?? 0;
      if (score < floor) {
        candidates.push({
          call, ruleId: rule.id, origin: 'rule', priority, status: 'excluded', hardMatch: false, softScore: score,
          exclusion: { stage: 'requires', reason: `${item.softWorst?.message ?? '约束不满足'}（拟合度 ${score.toFixed(2)}）`, violations },
        });
      } else {
        candidates.push({ call, ruleId: rule.id, origin: 'rule', priority, status: 'near-miss', hardMatch: false, softScore: score });
      }
    }
  }
  let chosen: { call: Call; mode: CallMode; ruleId: string | null; ruleIds?: string[]; rules: Evaluated[] } | null = null;
  let arbitration: ArbitrationTrace | undefined;
  let modeDetail: CallDecision['modeDetail'];
  let semanticNote: { category: string; text: string } | undefined;
  let fallbackNote: string | undefined;

  const blockPass = passBlockedByForce(facts);
  if (blockPass) {
    for (const item of evaluated) {
      if (item.call !== 'P') continue;
      item.hard = false;
      const c = candidates.find((x) => x.ruleId === item.ruleId && x.call === 'P');
      if (c) {
        c.status = 'excluded';
        c.hardMatch = false;
        c.exclusion = { stage: 'when', reason: '逼叫尚未结束，未到局且未被争叫时不能 Pass' };
      }
    }
  }
  const hardOnes = evaluated.filter((e) => e.hard && !(blockPass && e.call === 'P'));
  if (hardOnes.length > 0) {
    const topPriority = Math.max(...hardOnes.map((e) => e.priority));
    const top = hardOnes.filter((e) => e.priority === topPriority);
    const calls = [...new Set(top.map((e) => e.call))];
    if (calls.length > 1) {
      throw new SystemConflictError(`规则冲突：${top.map((e) => e.ruleId).join(' / ')} 同优先级且同时命中但叫品不同`, ctx?.state.id ?? '', top.map((e) => e.ruleId));
    }
    chosen = {
      call: calls[0]!, mode: 'hard', ruleId: top[0]!.ruleId,
      ...(top.length > 1 ? { ruleIds: top.map((e) => e.ruleId) } : {}),
      rules: top,
    };
    for (const e of evaluated) {
      if (e.hard && e.priority === topPriority && e.call === chosen.call) {
        const c = candidates.find((x) => x.ruleId === e.ruleId);
        if (c) c.status = 'selected';
      } else if (e.hard) {
        const c = candidates.find((x) => x.ruleId === e.ruleId);
        if (c) c.exclusion = { stage: 'priority', reason: `优先级低于所选规则 ${priorityLabel(topPriority)}` };
      }
    }
  } else {
    const softOnes = evaluated
      .filter((e) => e.whenOk && !e.hard)
      .sort((a, b) => (b.softScore ?? 0) - (a.softScore ?? 0) || b.priority - a.priority);
    if (softOnes.length > 0 && (softOnes[0]!.softScore ?? 0) >= config.fastPath.fastThreshold) {
      const best = softOnes[0]!;
      chosen = { call: best.call, mode: 'soft', ruleId: best.ruleId, rules: [best] };
      const c = candidates.find((x) => x.ruleId === best.ruleId);
      if (c) c.status = 'selected';
    } else if (softOnes.length > 0 && config.fastPath.degradeToSoft && (softOnes[0]!.softScore ?? 0) >= config.fastPath.candidateFloor) {
      // 软拟合降级选择：不再直接落 fallback（08 §5）
      const best = softOnes[0]!;
      chosen = { call: best.call, mode: 'soft', ruleId: best.ruleId, rules: [best] };
      modeDetail = { degraded: true, gap: 'runtime' };
      const c = candidates.find((x) => x.ruleId === best.ruleId);
      if (c) c.status = 'selected';
    } else if (softOnes.length > 0) {
      modeDetail = { degraded: true };
    }
    if (!chosen && facts.asking_pending) {
      const ans = semanticKeycardReply(req.hand, facts);
      if (ans && legalSet.has(ans.call)) {
        chosen = { call: ans.call, mode: 'semantic', ruleId: null, rules: [] };
        semanticNote = { category: 'keycard_reply', text: ans.text };
        candidates.push({
          call: ans.call, ruleId: null, origin: 'rule', priority: 0, status: 'selected', hardMatch: false,
        });
      }
    }
    if (!chosen) {
      // 代码级自然 fallback 层（BB fallback.py 对照）：按通用桥牌语义生成加叫/新花/无将/逼局落位
      const natural = generateNaturalFallbacks({
        legal, facts, view,
        weHaveActed: Boolean(facts.partner_bid || (facts.my_calls ?? 0) > 0 || facts.opponent_bid),
      });
      const best = natural[0]!;
      chosen = { call: best.call, mode: 'fallback', ruleId: null, rules: [] };
      fallbackNote = best.show;
      modeDetail = { gap: 'undiscussed' };
      candidates.push({
        call: best.call, ruleId: null, origin: 'fallback', priority: best.priority, status: 'selected', hardMatch: false,
        isFallback: true, exclusion: { stage: 'undiscussed', reason: best.show },
      });
      for (const alt of natural.slice(1, 6)) {
        candidates.push({
          call: alt.call, ruleId: null, origin: 'fallback', priority: alt.priority, status: 'excluded', hardMatch: false,
          isFallback: true, exclusion: { stage: 'undiscussed', reason: alt.show },
        });
      }
    }
  }

  // 推理与 establishes
  const knowledgeNow = cloneKnowledge(knowledge);
  const seatKnowledge = knowledgeNow.bySeat[req.seat];
  const prevEst = knowledgeNow.bySeat[req.seat]!.establishes;
  const callIndex = req.auction.length;
  const added: ConstraintEntry[] = [];
  const derivedList: InferenceDelta['derivedDenies'] = [];
  let nextEst = prevEst;

  if (chosen.mode !== 'fallback' && chosen.mode !== 'undiscussed' && chosen.rules.length > 0) {
    for (const e of chosen.rules) {
      const announced = announcedOf(e.rule);
      if (announced) {
        const entry: ConstraintEntry = { constraint: announced, source: 'rule', ruleId: e.ruleId, callIndex };
        seatKnowledge.shows.push(entry);
        added.push(entry);
      }
      for (const d of e.rule.denies ?? []) {
        if (d.constraint) {
          const entry: ConstraintEntry = { constraint: d.constraint, source: 'rule', ruleId: e.ruleId, callIndex, strength: d.strength ?? 'strong', ...(d.text ? { text: d.text } : {}) };
          seatKnowledge.denies.push(entry);
          added.push(entry);
        }
      }
      nextEst = mergeEstablishes(nextEst, e.rule.establishes, req.seat, chosen.call, callIndex);
    }
    // 派生 denies（对照 BB priority-ordered negative inference）：
    // 同 context 中优先级更高、when 成立、被跳过的规则，其 requires 取反即对手牌/后续推理的否定约束；
    // 无 requires 时退回 shows；derivedDenies:'off' 可关闭。上限 16 条防止知识爆炸。
    const derivedCap = 16;
    const higher = evaluated
      .filter((x) => x.whenOk
        && x.priority > (chosen!.rules[0]?.priority ?? 0)
        && x.call !== chosen!.call
        && x.rule.derivedDenies !== 'off'
        && (x.rule.requires || x.rule.shows))
      .sort((a, b) => b.priority - a.priority)
      .slice(0, derivedCap);
    for (const x of higher) {
      const base = x.rule.requires ?? x.rule.shows;
      if (!base || base.kind === 'true') continue;
      const strength: 'strong' | 'soft' = x.rule.derivedDenies === 'soft' ? 'soft' : 'strong';
      const constraint: Constraint = negate(base);
      const entry: ConstraintEntry = { constraint, source: 'derived', ruleId: x.ruleId, callIndex, strength };
      seatKnowledge.denies.push(entry);
      added.push(entry);
      derivedList.push({ fromRule: x.ruleId, showRule: chosen.ruleId ?? '', constraint, strength });
    }
  }
  seatKnowledge.establishes = nextEst;

  let alert: CallDecision['alert'] = null;
  if (chosen.rules.length > 0) {
    const alertRules = chosen.rules.filter((e) => e.rule.alert?.required);
    if (alertRules.length > 0) alert = { required: true, ...(alertRules[0]!.rule.alert?.text ? { text: alertRules[0]!.rule.alert!.text } : {}) };
  }
  const explain = chosen.rules.length > 0
    ? explainOf({ explain: chosen.rules.map((e) => e.rule.explain).filter(Boolean).join('；'), shows: announcedOf(chosen.rules[0]!.rule), requires: chosen.rules[0]!.rule.requires, denies: (chosen.rules[0]!.rule.denies ?? []) as Array<{ constraint?: Constraint }> }, chosen.call, facts, system)
    : chosen.mode === 'semantic' && semanticNote
      ? `通用语义推断：${semanticNote.text}`
      : chosen.mode === 'fallback'
        ? `自然 fallback：${describeCall(chosen.call)}${fallbackNote ? `（${fallbackNote}）` : '（规则未完全覆盖）'}`
        : '';

  const decision: CallDecision = {
    seat: req.seat,
    call: chosen.call,
    mode: chosen.mode,
    ruleId: chosen.ruleId,
    ...(chosen.ruleIds ? { ruleIds: chosen.ruleIds } : {}),
    explain,
    alert,
    establishes: nextEst,
    candidates: candidates.sort((a, b) => rankStatus(a.status) - rankStatus(b.status) || b.priority - a.priority || (b.softScore ?? 0) - (a.softScore ?? 0)),
    inference: {
      added,
      derivedDenies: derivedList,
      seatSummary: (['N', 'E', 'S', 'W'] as Seat[]).map((s) => ({ seat: s, shows: knowledgeNow.bySeat[s].shows.length, denies: knowledgeNow.bySeat[s].denies.length })),
    },
    ...(modeDetail ? { modeDetail } : {}),
    ...(semanticNote ? { semanticInference: semanticNote } : {}),
    config,
    source: 'rule',
  };
  if (arbitration) decision.arbitration = arbitration;
  return decision;
}

export interface ConsistentSampleInput {
  system: LoadedSystem;
  auction: readonly Call[];
  dealer: Seat;
  vulnerability: Vulnerability;
  /** 我方视角座位：该座位手牌固定，其搭档的叫品必须由引擎复现 */
  seat: Seat;
  hand: Hand;
  /** 当前推理知识（用于给搭档手牌加 shows 预筛选，可省略） */
  knowledge?: ConstraintContext;
  count?: number;
  seed?: string | number;
  timeBudgetMs?: number;
  maxAttempts?: number;
}

export interface ConsistentSampleResult {
  deals: Deal[];
  attempts: number;
  accepted: number;
  degraded: boolean;
  elapsedMs: number;
}

function handFromCards(cards: readonly Card[]): Hand {
  const hand: { S: string[]; H: string[]; D: string[]; C: string[] } = { S: [], H: [], D: [], C: [] };
  for (const c of cards) hand[cardSuit(c)].push(cardRank(c));
  return {
    S: sortSuitRanks(hand.S as never),
    H: sortSuitRanks(hand.H as never),
    D: sortSuitRanks(hand.D as never),
    C: sortSuitRanks(hand.C as never),
  } as unknown as Hand;
}

/**
 * 叫牌一致采样（对照 BridgeBidder sample_consistent_deals）：
 * 固定我方手牌，随机发其余 39 张；对每副候选牌从空知识重放当前叫牌：
 *  - 搭档座位用引擎 chooseBid 复现实际叫品（不一致则整副拒绝，自动带上双方正/负推理）；
 *  - 我方/对手座位按给定实际叫品推进（对手不要求按我方体系复现）；
 *  - 搭档 shows 约束作为预筛选（有则先检查）。
 * 时间/尝试次数耗尽时返回已接受牌并标记 degraded。确定性由 seed 保证。
 */
export function sampleConsistentDeals(input: ConsistentSampleInput): ConsistentSampleResult {
  const count = input.count ?? 12;
  const maxAttempts = input.maxAttempts ?? Math.max(200, count * 20);
  const timeBudgetMs = input.timeBudgetMs ?? 1000;
  const seed = input.seed ?? 'consistent-sample';
  const started = Date.now();
  const rng = createRng(seed);
  const partner = partnerOf(input.seat);
  const myCards = new Set(handCards(input.hand));
  const pool = fullDeck().filter((c) => !myCards.has(c));
  const otherSeats = (['N', 'E', 'S', 'W'] as Seat[]).filter((x) => x !== input.seat);
  const partnerShows = (input.knowledge?.bySeat[partner]?.shows ?? []).map((e) => e.constraint);
  const deals: Deal[] = [];
  let attempts = 0;
  let rejectedConstraint = 0;
  let rejectedReplay = 0;
  while (deals.length < count && attempts < maxAttempts && Date.now() - started < timeBudgetMs) {
    attempts += 1;
    const shuffled = shuffle(rng, pool);
    const deal = { [input.seat]: input.hand } as unknown as Record<Seat, Hand>;
    for (let i = 0; i < otherSeats.length; i += 1) {
      deal[otherSeats[i]!] = handFromCards(shuffled.slice(i * 13, (i + 1) * 13));
    }
    const candidate = deal as unknown as Deal;
    if (partnerShows.length > 0) {
      const pv = handView(candidate[partner], partner);
      if (!partnerShows.every((c) => evaluate(c, pv).ok)) {
        rejectedConstraint += 1;
        continue;
      }
    }
    let session = createSession({
      system: input.system, oppSystem: input.system, deal: candidate,
      dealer: input.dealer, vulnerability: input.vulnerability,
      userSeat: input.seat, mode: 'with-opponent', seed: `${seed}-${attempts}`,
      // 复现校验用确定性 fast path（不做软拟合降级），避免手牌明显不符却因软分落到同一叫品
      engineConfig: { fastPath: { degradeToSoft: false } } as Partial<EngineConfig>,
    });
    let ok = true;
    for (const call of input.auction) {
      const st = auctionState(session.state.calls, input.dealer);
      if (st.ended || !st.turn) { ok = false; break; }
      try {
        if (st.turn === partner) {
          const next = session.autoCall();
          const got = next.state.decisions[next.state.decisions.length - 1];
          if (!got || got.call !== call) { ok = false; break; }
          session = next;
        } else {
          session = session.apply(call);
        }
      } catch {
        ok = false;
        break;
      }
    }
    if (ok) deals.push(candidate);
    else rejectedReplay += 1;
  }
  return {
    deals, attempts, accepted: deals.length,
    degraded: deals.length < count && Date.now() - started >= timeBudgetMs,
    elapsedMs: Date.now() - started,
  };
}

/** 给 chooseBidAsync 用的 SamplerPort 适配器（自动用当前叫牌做一致性采样） */
export function createAuctionConsistentSampler(opts: {
  system: LoadedSystem;
  auction: readonly Call[];
  dealer: Seat;
  vulnerability: Vulnerability;
  knowledge?: ConstraintContext;
  timeBudgetMs?: number;
  maxAttempts?: number;
}): SamplerPort {
  return {
    sampleDeals(input) {
      return sampleConsistentDeals({
        system: opts.system, auction: opts.auction, dealer: opts.dealer, vulnerability: opts.vulnerability,
        seat: input.fixedSeat, hand: input.fixedHand, knowledge: opts.knowledge,
        count: input.count, seed: input.seed, timeBudgetMs: opts.timeBudgetMs, maxAttempts: opts.maxAttempts,
      }).deals;
    },
  };
}

export interface ArbitrationPorts {
  solver?: SolverPort;
  sampler?: SamplerPort;
  clock?: Clock;
}

/**
 * 异步决策入口（08 §5）：先走同步 chooseBid；仅当其为“软拟合降级”且存在接近的候选窗口、
 * 且注入了 sampler+solver 时尝试模拟仲裁；仲裁失败/超时/无显著收益则保留同步结果。
 */
export async function chooseBidAsync(req: BidRequest, ports: ArbitrationPorts = {}): Promise<CallDecision> {
  const decision = chooseBid(req);
  const cfg = decision.config;
  if (decision.mode !== 'soft' || !decision.modeDetail?.degraded) return decision;
  if (req.mode === 'user-override') return decision;
  if (!cfg.arbitration.enabled || !ports.solver || !ports.sampler) return decision;

  const window = decision.candidates
    .filter((c) => c.origin === 'rule' && (c.status === 'selected' || c.status === 'near-miss') && c.hardMatch === false)
    .filter((c) => (c.softScore ?? 0) >= cfg.fastPath.candidateFloor)
    .sort((a, b) => (b.softScore ?? 0) - (a.softScore ?? 0) || b.priority - a.priority)
    .slice(0, cfg.arbitration.maxCandidates);
  const uniqueByCall: typeof window = [];
  for (const c of window) if (!uniqueByCall.some((x) => x.call === c.call)) uniqueByCall.push(c);
  if (uniqueByCall.length < cfg.arbitration.minCandidates) return decision;
  const topScore = uniqueByCall[0]!.softScore ?? 0;
  const secondScore = uniqueByCall[1]!.softScore ?? 0;
  const fastWinner = decision.call;

  const stateKey = `${req.dealer}|${req.auction.map((c, i) => `${['N', 'E', 'S', 'W'][( ['N','E','S','W'].indexOf(req.dealer) + i) % 4]}:${c}`).join(' ')}`;
  const seed = `${stateKey}|${req.system.configDigest}`;
  const clock: Clock = ports.clock ?? { now: () => Date.now() };
  const started = clock.now();
  const elapsed = () => clock.now() - started;

  const trace: ArbitrationTrace = {
    trigger: `soft-degraded margin ${(topScore - secondScore).toFixed(3)} < ${cfg.fastPath.fastThreshold}`,
    candidates: [],
    fastPathWinner: fastWinner,
    chosen: fastWinner,
    samples: 0,
    seed,
    degraded: true,
    overturned: false,
    elapsedMs: 0,
  };
  const finish = (outcome: CallDecision): CallDecision => {
    trace.elapsedMs = Math.max(0, elapsed());
    return outcome;
  };

  // 仲裁仅在快速赢家与次优足够接近（< marginTrigger）时触发
  if (topScore - secondScore >= cfg.arbitration.marginTrigger) {
    trace.degraded = false;
    trace.elapsedMs = Math.max(0, elapsed());
    return { ...decision, arbitration: trace };
  }

  let deals: Deal[];
  try {
    deals = ports.sampler.sampleDeals({
      fixedSeat: req.seat, fixedHand: req.hand, seatConstraints: {},
      count: cfg.arbitration.samplesPerCandidate, seed,
    });
  } catch {
    return finish({ ...decision, arbitration: trace });
  }
  if (!deals || deals.length === 0) return finish({ ...decision, arbitration: trace });

  const gains = new Map<Call, number[]>();
  for (const c of uniqueByCall) gains.set(c.call, []);
  try {
    for (const deal of deals) {
      if (elapsed() > cfg.arbitration.timeoutMs) return finish({ ...decision, arbitration: trace });
      const table = await ports.solver.ddTable(deal, req.dealer, req.vulnerability);
      const scoreOf = (call: Call): number | null => {
        const contract = deriveContract([...req.auction, call], req.dealer);
        if (!contract) return null;
        const tricks = table.tricks?.[contract.denom]?.[contract.declarer];
        if (typeof tricks !== 'number') return null;
        const parts = scoreContract({ contract, tricks, vulnerability: req.vulnerability });
        return sideOf(req.seat) === 'NS' ? parts.nsScore : -parts.nsScore;
      };
      const base = scoreOf(fastWinner);
      if (base === null) continue;
      for (const c of uniqueByCall) {
        if (c.call === fastWinner) continue;
        const s = scoreOf(c.call);
        if (s === null) continue;
        gains.get(c.call)!.push(impsForDiff(s - base));
      }
      trace.samples += 1;
    }
  } catch {
    return finish({ ...decision, arbitration: trace });
  }

  let best: { call: Call; mean: number } | null = null;
  for (const c of uniqueByCall) {
    if (c.call === fastWinner) continue;
    const list = gains.get(c.call) ?? [];
    if (list.length === 0) continue;
    const mean = list.reduce((a, b) => a + b, 0) / list.length;
    const variance = list.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, list.length - 1);
    const stderr = Math.sqrt(variance / list.length);
    trace.candidates.push({ call: c.call, meanImp: mean, stderr });
    if (!best || mean > best.mean) best = { call: c.call, mean };
  }
  trace.degraded = false;
  if (!best || best.mean < cfg.arbitration.minGainImps) return finish({ ...decision, arbitration: trace });
  const stat = trace.candidates.find((c) => c.call === best!.call)!;
  if (stat.meanImp <= cfg.arbitration.gainStderrMultiplier * stat.stderr) return finish({ ...decision, arbitration: trace });

  const winner = uniqueByCall.find((c) => c.call === best!.call)!;
  trace.chosen = winner.call;
  trace.overturned = true;
  const selectedCandidates = decision.candidates.map((c) => {
    if (c.ruleId === winner.ruleId && c.call === winner.call) return { ...c, status: 'selected' as const, exclusion: undefined };
    if (c.call === fastWinner && c.status === 'selected') return { ...c, status: 'losing-arbitration' as const };
    return c;
  });
  return finish({
    ...decision,
    call: winner.call,
    ruleId: winner.ruleId,
    mode: 'arbitrated',
    explain: decision.explain,
    candidates: selectedCandidates,
    arbitration: trace,
    modeDetail: undefined,
  });
}

function priorityLabel(p: number): string {
  return String(p);
}
function rankStatus(s: CandidateTrace['status']): number {
  return s === 'selected' ? 0 : s === 'near-miss' ? 1 : s === 'losing-arbitration' ? 2 : 3;
}

export function explainBid(req: BidRequest): string {
  return chooseBid(req).explain;
}

export interface SessionInput {
  system: LoadedSystem;
  oppSystem?: LoadedSystem;
  deal: Deal;
  dealer: Seat;
  vulnerability: Vulnerability;
  userSeat: Seat | null;
  mode: 'no-opponent' | 'with-opponent' | 'selfplay';
  engineConfig?: Partial<EngineConfig>;
  seed: string | number;
  solver?: SolverPort;
  sampler?: SamplerPort;
  clock?: Clock;
}
export interface SessionState {
  calls: readonly Call[];
  decisions: readonly CallDecision[];
  knowledge: ConstraintContext;
  ended: boolean;
  gap?: { callIndex: number; seat: Seat; message: string } | null;
  contract?: Contract | null;
}
export interface AuctionSession {
  readonly state: SessionState;
  readonly input: SessionInput;
  apply(call: Call): AuctionSession;
  autoCall(): AuctionSession;
  undoTo(callIndex: number): AuctionSession;
  suggested(): CallDecision | null;
}

function engineSeats(input: SessionInput): (seat: Seat) => boolean {
  // 全流程无对手自对弈（userSeat=null）：NS 由引擎代叫，EW 自动 Pass（见 autoCall）
  if (input.mode === 'no-opponent' && input.userSeat === null) return (seat) => sideOf(seat) === 'NS';
  if (input.mode === 'selfplay' || input.userSeat === null) return () => true;
  if (input.mode === 'no-opponent') return (seat) => seat === partnerOf(input.userSeat!) || seat === input.userSeat! ? seat !== input.userSeat! : false;
  return (seat) => seat !== input.userSeat;
}

function systemForSeat(input: SessionInput, seat: Seat): LoadedSystem {
  if (input.mode === 'selfplay') {
    // 有敌手自对弈：NS 用体系 system，EW 用对手体系 oppSystem（缺省同体系）
    if (input.oppSystem && sideOf(seat) === 'EW') return input.oppSystem;
    return input.system;
  }
  if (input.userSeat === null) return input.system;
  const userSide = sideOf(input.userSeat);
  if (sideOf(seat) === userSide) return input.system;
  return input.oppSystem ?? input.system;
}

function buildSession(input: SessionInput, calls: Call[], decisions: CallDecision[], knowledge: ConstraintContext, gap: SessionState['gap'] = null): AuctionSession {
  const st = auctionState(calls, input.dealer);
  const ended = st.ended;
  const state: SessionState = {
    calls,
    decisions,
    knowledge,
    ended,
    gap,
    contract: ended ? deriveContract(calls, input.dealer) : null,
  };
  const isEngine = engineSeats(input);

  const doApply = (call: Call, asUser: boolean): AuctionSession => {
    if (ended) throw new IllegalTurnError('叫牌已结束');
    const seat = st.turn;
    const legal = legalCalls(calls, seat);
    if (!legal.includes(call)) throw new IllegalCallError('ILLEGAL_CALL', `非法叫品 ${call}（座位 ${seat}）`, { call, seat });
    const system = systemForSeat(input, seat);
    const decision = asUser
      ? buildUserDecision(input, system, calls, seat, call, knowledge)
      : chooseBid({ system, config: input.engineConfig, auction: calls, dealer: input.dealer, vulnerability: input.vulnerability, seat, hand: input.deal[seat], knowledge });
    const nextCalls = [...calls, call];
    const nextDecisions = [...decisions, decision];
    // 用户/引擎决策都写入推理知识（否则用户手动叫出的 4NT 等约定无法传达给同伴）
    const nextKnowledge = applyInference(knowledge, decision);
    return buildSession(input, nextCalls, nextDecisions, nextKnowledge);
  };

  return {
    state,
    input,
    apply(call: Call): AuctionSession {
      return doApply(call, true);
    },
    autoCall(): AuctionSession {
      if (ended) throw new IllegalTurnError('叫牌已结束');
      const seat = st.turn;
      const noOpponentPass = input.mode === 'no-opponent' && (
        input.userSeat === null ? sideOf(seat) === 'EW' : (seat !== input.userSeat && seat !== partnerOf(input.userSeat))
      );
      if (noOpponentPass) {
        const passDecision: CallDecision = {
          seat, call: 'P', mode: 'hard', ruleId: null, explain: '无对手模式：对手自动 Pass', alert: null,
          establishes: knowledge.bySeat[seat]!.establishes, candidates: [],
          inference: { added: [], derivedDenies: [], seatSummary: [] },
          config: mergeEngineConfig(DEFAULT_ENGINE_CONFIG, input.engineConfig), source: 'rule',
        };
        return buildSession(input, [...calls, 'P'], [...decisions, passDecision], knowledge);
      }
      if (!isEngine(seat)) throw new IllegalTurnError(`座位 ${seat} 由玩家操作，不能 autoCall`);
      const system = systemForSeat(input, seat);
      try {
        const decision = chooseBid({ system, config: input.engineConfig, auction: calls, dealer: input.dealer, vulnerability: input.vulnerability, seat, hand: input.deal[seat], knowledge });
        const legalNow = legalCalls(calls, seat);
        if (!legalNow.includes(decision.call)) {
          throw new IllegalCallError('ILLEGAL_CALL', `引擎产生非法叫品 ${decision.call}（座位 ${seat}）`, { call: decision.call, seat });
        }
        return buildSession(input, [...calls, decision.call], [...decisions, decision], applyInference(knowledge, decision));
      } catch (error) {
        if (error instanceof NoMatchError) {
          return buildSession(input, calls, decisions, knowledge, { callIndex: calls.length, seat, message: error.message });
        }
        throw error;
      }
    },
    undoTo(callIndex: number): AuctionSession {
      const target = Math.max(0, Math.min(callIndex, calls.length));
      return replaySession(input, calls.slice(0, target));
    },
    suggested(): CallDecision | null {
      if (ended) return null;
      const seat = st.turn;
      if (input.userSeat !== null && seat !== input.userSeat) return null;
      const system = systemForSeat(input, seat);
      try {
        return chooseBid({ system, config: input.engineConfig, auction: calls, dealer: input.dealer, vulnerability: input.vulnerability, seat, hand: input.deal[seat], knowledge });
      } catch (error) {
        if (error instanceof NoMatchError) return null;
        throw error;
      }
    },
  };
}

function buildUserDecision(input: SessionInput, system: LoadedSystem, auction: readonly Call[], seat: Seat, call: Call, knowledge: ConstraintContext): CallDecision {
  const config = mergeEngineConfig(DEFAULT_ENGINE_CONFIG, input.engineConfig);
  const side = sideStateOf(seat, knowledge);
  const facts = computeCallFacts({ auction, dealer: input.dealer, seat, system, sideState: side });
  let ctx = null;
  try {
    ctx = resolveContext(system, auction, input.dealer, seat, { sideState: side });
  } catch {
    ctx = null;
  }
  const view = handView(input.deal[seat], seat);
  const evalContext = evalCtx(system, config);
  const legalNow = legalCalls(auction, seat);
  const callIndex = auction.length;
  const ruleEntries = (rule: NonNullable<typeof ctx>['state']['state']['rules'][number]): ConstraintEntry[] => {
    const out: ConstraintEntry[] = [];
    const announced = announcedOf(rule);
    if (announced) out.push({ constraint: announced, source: 'rule', ruleId: rule.id, callIndex });
    for (const d of rule.denies ?? []) {
      if (d.constraint) out.push({ constraint: d.constraint, source: 'rule', ruleId: rule.id, callIndex, strength: d.strength ?? 'strong', ...(d.text ? { text: d.text } : {}) });
    }
    return out;
  };
  // 结构匹配：叫品/action、约定开关、when 都满足（先不看 requires）
  const structural = (ctx?.state.state.rules ?? []).filter((rule) => {
    if (rule.call) {
      if (rule.call !== call) return false;
    } else if (rule.action) {
      const ra = resolveAction(rule.action, { legal: legalNow, facts });
      if (!ra.ok || ra.call !== call) return false;
    } else {
      return false;
    }
    const conv = checkConventionEnabled(rule.convention, system);
    if (!conv.ok) return false;
    return evaluateWhen(rule.when, facts, { isConventionEnabled: system.isConventionEnabled, config: system.config }).ok;
  }).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const hardMatch = structural.find((rule) => !rule.requires || evaluate(rule.requires, view, evalContext).ok);
  const primary = hardMatch ?? structural[0];
  if (primary) {
    const est = mergeEstablishes(knowledge.bySeat[seat]!.establishes, primary.establishes, seat, call, callIndex);
    const alert = primary.alert?.required ? { required: true, ...(primary.alert.text ? { text: primary.alert.text } : {}) } : null;
    const added = ruleEntries(primary);
    const baseExplain = explainOf({ explain: primary.explain, shows: announcedOf(primary), requires: primary.requires, denies: primary.denies as Array<{ constraint?: Constraint }> }, call, facts, system) || `玩家叫牌：${describeCall(call)}`;
    if (hardMatch) {
      return {
        seat, call, mode: 'user', ruleId: primary.id,
        explain: baseExplain,
        alert, establishes: est, candidates: [],
        inference: { added, derivedDenies: [], seatSummary: [] },
        config, source: 'user',
      };
    }
    // 体系对此叫品有定义，只是当前手牌不完全满足门槛：仍按该叫品的体系含义传播给同伴（用户 override）
    const violations = primary.requires ? evaluate(primary.requires, view, evalContext).violations : [];
    const why = violations.map((v) => v.message).slice(0, 2).join('；') || '手牌条件不完全满足';
    return {
      seat, call, mode: 'user', ruleId: primary.id,
      explain: `手牌条件偏差（${why}）；按体系仍解释为：${baseExplain}`,
      alert, establishes: est, candidates: [],
      inference: { added, derivedDenies: [], seatSummary: [] },
      modeDetail: { gap: 'outside-rule' },
      config, source: 'user',
    };
  }
  const estBase = knowledge.bySeat[seat]!.establishes;
  const inferred = inferCallSemantics({ call, facts, rkcbEnabled: system.isConventionEnabled('rkcb') });
  const estInferred = inferred.establishes
    ? mergeEstablishes(estBase, inferred.establishes, seat, call, callIndex)
    : estBase;
  return {
    seat, call, mode: 'undiscussed', ruleId: null,
    explain: `玩家手动叫牌：${describeCall(call)}（体系未定义精确规则；通用语义推断：${inferred.text}）`,
    alert: null, establishes: estInferred, candidates: [], inference: { added: [], derivedDenies: [], seatSummary: [] },
    modeDetail: { undiscussed: true }, semanticInference: { category: inferred.category, text: inferred.text },
    config, source: 'user',
  };
}

/** 供 UI / 预校验：对未定义叫品给出通用语义推断（不改变规则优先级） */
export function inferCallMeaning(
  req: Pick<BidRequest, 'system' | 'auction' | 'dealer' | 'seat' | 'knowledge'>,
  call: Call,
): CallSemantics {
  const side = sideStateOf(req.seat, req.knowledge);
  const facts = computeCallFacts({ auction: req.auction, dealer: req.dealer, seat: req.seat, system: req.system, sideState: side });
  return inferCallSemantics({ call, facts, rkcbEnabled: req.system.isConventionEnabled('rkcb') });
}

function applyInference(prev: ConstraintContext, decision: CallDecision): ConstraintContext {
  const next = cloneKnowledge(prev);
  const sk = next.bySeat[decision.seat];
  for (const entry of decision.inference.added) {
    if (entry.source === 'derived') sk.denies.push({ ...entry });
    else if (entry.source === 'rule') {
      // 区分 shows / denies：由 decision.inference.added 中各 entry 的归属决定
      const target = decision.inference.derivedDenies.some((d) => d.constraint === entry.constraint) ? sk.denies : sk.shows;
      // shows 与 denies 均可能进入 added；通过是否在规则 denies 里判断：此处用简单判定（entry 有 strength 且源于 denies 条目时也进 denies）
      void target;
    }
  }
  // 重新按规则 shows/denies 写入更可靠：added 中 source === 'rule' 的条目由 chooseBid 已经分别 push 到 knowledge 暂存？本函数只保存条目，按 entry 是否被标记：
  // 约定：engine 在 added 中把 shows 放前、denies 紧随——改用 decision.inference 约定不可靠；此处统一根据 constraint 是否在 selected rule shows 无法还原。
  // 因此 applyInference 只处理 derived；rule shows/denies 已由 chooseBid 内的临时 knowledge 计算但不返回。
  for (const d of decision.inference.added) {
    if (d.source === 'derived') {
      if (!sk.denies.some((e) => e.source === 'derived' && e.ruleId === d.ruleId && e.callIndex === d.callIndex && e.strength === d.strength)) {
        sk.denies.push({ ...d });
      }
    } else if (d.source === 'rule') {
      // 依据 entry 是否在 derivedDenies 外：使用 entry 上是否带 strength 区分（显式 denies 带 strength；shows 不带）
      if (d.strength) {
        if (!sk.denies.some((e) => e.source === 'rule' && e.ruleId === d.ruleId && e.callIndex === d.callIndex && JSON.stringify(e.constraint) === JSON.stringify(d.constraint))) sk.denies.push({ ...d });
      } else if (!sk.shows.some((e) => e.source === 'rule' && e.ruleId === d.ruleId && e.callIndex === d.callIndex && JSON.stringify(e.constraint) === JSON.stringify(d.constraint))) {
        sk.shows.push({ ...d });
      }
    }
  }
  sk.establishes = { ...decision.establishes, asking: decision.establishes.asking ? { ...decision.establishes.asking } : null };
  return next;
}

export function replaySession(input: SessionInput, calls: readonly Call[]): AuctionSession {
  let session = buildSession(input, [], [], emptyKnowledge());
  const isEngine = engineSeats(input);
  for (const call of calls) {
    const seat = auctionState(session.state.calls, input.dealer).turn;
    const asUser = input.userSeat !== null && seat === input.userSeat;
    if (asUser || !isEngine(seat)) session = session.apply(call);
    else {
      // 引擎座位：重放记录中的决策（重算，保证与直接到达一致）
      session = session.autoCall();
    }
  }
  return session;
}

export function createSession(input: SessionInput): AuctionSession {
  return buildSession(input, [], [], emptyKnowledge());
}

export function replayWithDecisions(input: SessionInput): AuctionSession {
  return createSession(input);
}

export const engineInternals = { describeCall, describeCallShort, mergeEstablishes, buildUserDecision };
