import {
  auctionState, deriveContract, legalCalls, parseBid, partnerOf, sideOf,
  type Call, type Contract, type Deal, type Hand, type Seat, type Side, type Vulnerability,
} from '@hayato/bridge-core';
import {
  describe as describeConstraint, evaluate, handView, scoreSoft,
  DEFAULT_SOFT_WEIGHTS, type Constraint, type EvalContext, type SoftWeights, type Violation,
} from '@hayato/bridge-constraints';
import {
  AmbiguousContextError, computeCallFacts, evaluateWhen, resolveContext,
  type CallFacts, type EstablishSpec, type LoadedSystem,
} from '@hayato/bridge-system';

export interface FastPathConfig {
  fullMatch: number;
  fastThreshold: number;
  candidateFloor: number;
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
  fastPath: { fullMatch: 1.0, fastThreshold: 0.9, candidateFloor: 0.25 },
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

export type CallMode = 'hard' | 'soft' | 'arbitrated' | 'fallback' | 'undiscussed' | 'user';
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
    stage: 'when' | 'requires' | 'priority' | 'arbitration' | 'undiscussed';
    reason: string;
    violations?: Violation[];
  };
  isFallback?: boolean;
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
  const next: EstablishState = { ...prev, asking: prev.asking ? { ...prev.asking } : null };
  if (!next.agreedSuit) delete next.agreedSuit;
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
  if (spec.answers && prev.asking && prev.asking.convention === spec.answers) next.asking = null;
  return next;
}

function checkConventionEnabled(ruleConvention: string | undefined, system: LoadedSystem): { ok: boolean; reason?: string } {
  if (ruleConvention && !system.isConventionEnabled(ruleConvention)) {
    return { ok: false, reason: `约定叫 ${ruleConvention} 未启用` };
  }
  return { ok: true };
}

function explainOf(rule: { explain?: string; shows?: Constraint; denies?: Array<{ constraint?: Constraint }> }, call: Call, facts: CallFacts, system: LoadedSystem): string {
  let text = rule.explain ?? '';
  const showsText = rule.shows ? describeConstraint(rule.shows, { refs: system.doc.namedConstraints }) : '';
  const deniesText = (rule.denies ?? [])
    .map((d) => (d.constraint ? describeConstraint(d.constraint, { refs: system.doc.namedConstraints }) : ''))
    .filter(Boolean)
    .join('；');
  text = text
    .replace(/\{call\}/g, describeCall(call))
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

export function chooseBid(req: BidRequest): CallDecision {
  const system = req.system;
  const config = mergeEngineConfig(DEFAULT_ENGINE_CONFIG, req.config);
  const state = auctionState(req.auction, req.dealer);
  if (state.ended) throw new IllegalTurnError('叫牌已结束');
  if (state.turn !== req.seat) throw new IllegalTurnError(`当前轮到 ${state.turn}，不是 ${req.seat}`);
  const legal = legalCalls(req.auction, req.seat);
  const view = handView(req.hand, req.seat);
  const evalContext = evalCtx(system, config);

  let ctx;
  try {
    ctx = resolveContext(system, req.auction, req.dealer, req.seat);
  } catch (error) {
    if (error instanceof AmbiguousContextError) throw new SystemConflictError(`情境冲突：${error.stateIds.join(', ')}`, error.stateIds.join(','), []);
    throw error;
  }
  const facts: CallFacts = ctx?.facts ?? computeCallFacts({ auction: req.auction, dealer: req.dealer, seat: req.seat, system });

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
  const rules = ctx?.state.state.rules ?? [];
  for (const rule of rules) {
    const priority = rule.priority ?? 0;
    const conv = checkConventionEnabled(rule.convention, system);
    let whenOk = conv.ok;
    let whenReason = conv.reason;
    if (whenOk) {
      const wr = evaluateWhen(rule.when, facts, { isConventionEnabled: system.isConventionEnabled, config: system.config });
      whenOk = wr.ok;
      whenReason = wr.reason;
    }
    if (!whenOk) {
      evaluated.push({ ruleId: rule.id, priority, call: rule.call, rule, whenOk: false, hard: false, whenReason });
      candidates.push({
        call: rule.call, ruleId: rule.id, origin: 'rule', priority,
        status: 'excluded', hardMatch: false,
        exclusion: { stage: 'when', reason: whenReason ?? 'when 条件不满足' },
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
    const item: Evaluated = { ruleId: rule.id, priority, call: rule.call, rule, whenOk: true, hard };
    if (!hard) {
      const s = scoreSoft(rule.requires!, view, evalContext);
      item.softScore = s.score;
      item.softWorst = s.worst;
      item.violations = violations;
    }
    evaluated.push(item);
    if (hard) {
      candidates.push({ call: rule.call, ruleId: rule.id, origin: 'rule', priority, status: 'excluded', hardMatch: true });
    } else {
      const floor = config.fastPath.candidateFloor;
      const score = item.softScore ?? 0;
      if (score < floor) {
        candidates.push({
          call: rule.call, ruleId: rule.id, origin: 'rule', priority, status: 'excluded', hardMatch: false, softScore: score,
          exclusion: { stage: 'requires', reason: `${item.softWorst?.message ?? '约束不满足'}（拟合度 ${score.toFixed(2)}）`, violations },
        });
      } else {
        candidates.push({ call: rule.call, ruleId: rule.id, origin: 'rule', priority, status: 'near-miss', hardMatch: false, softScore: score });
      }
    }
  }

  let chosen: { call: Call; mode: CallMode; ruleId: string | null; ruleIds?: string[]; rules: Evaluated[] } | null = null;
  let arbitration: ArbitrationTrace | undefined;
  let modeDetail: CallDecision['modeDetail'];

  const hardOnes = evaluated.filter((e) => e.hard);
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
    } else if (softOnes.length > 0) {
      const window = softOnes.filter((e) => (e.softScore ?? 0) >= config.fastPath.candidateFloor).slice(0, config.arbitration.maxCandidates);
      const fastWinner = softOnes[0]!;
      if (
        config.arbitration.enabled &&
        window.length >= config.arbitration.minCandidates &&
        window.length <= config.arbitration.maxCandidates &&
        (softOnes.length === 1 || (fastWinner.softScore ?? 0) - (softOnes[1]!.softScore ?? 0) < config.arbitration.marginTrigger) &&
        req.mode !== 'user-override'
      ) {
        // 仲裁层：无 solver/sampler 时降级回快速路径（在下面 fallback 前先保留快速赢家？L05：快速路径未定才触发；无仲裁时走 fallback）
        modeDetail = { degraded: true };
      }
      void fastWinner;
    }
    if (!chosen) {
      // fallback 层：通用回退（Pass），明确标记
      const call: Call = 'P';
      chosen = { call, mode: 'fallback', ruleId: null, rules: [] };
      candidates.push({
        call, ruleId: null, origin: 'fallback', priority: -1, status: 'selected', hardMatch: false,
        isFallback: true, exclusion: { stage: 'requires', reason: '无规则完全命中且无仲裁结果，走通用回退' },
      });
    }
  }

  // 推理与 establishes
  const knowledge = cloneKnowledge(req.knowledge);
  const seatKnowledge = knowledge.bySeat[req.seat];
  const prevEst = knowledge.bySeat[req.seat]!.establishes;
  const callIndex = req.auction.length;
  const added: ConstraintEntry[] = [];
  const derivedList: InferenceDelta['derivedDenies'] = [];
  let nextEst = prevEst;

  if (chosen.mode !== 'fallback' && chosen.mode !== 'undiscussed' && chosen.rules.length > 0) {
    for (const e of chosen.rules) {
      if (e.rule.shows) {
        const entry: ConstraintEntry = { constraint: e.rule.shows, source: 'rule', ruleId: e.ruleId, callIndex };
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
    // 派生 denies：同 context 中优先级更高、when 成立、被跳过的规则取反
    const derivedCap = 8;
    const higher = evaluated
      .filter((x) => x.whenOk && x.priority > (chosen!.rules[0]?.priority ?? 0) && x.call !== chosen!.call && x.rule.shows && x.rule.derivedDenies !== 'off')
      .sort((a, b) => b.priority - a.priority)
      .slice(0, derivedCap);
    for (const x of higher) {
      const strength: 'strong' | 'soft' = x.rule.derivedDenies === 'soft' ? 'soft' : 'strong';
      const constraint: Constraint = { kind: 'not', of: x.rule.shows! };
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
    ? explainOf({ explain: chosen.rules.map((e) => e.rule.explain).filter(Boolean).join('；'), shows: chosen.rules[0]!.rule.shows, denies: (chosen.rules[0]!.rule.denies ?? []) as Array<{ constraint?: Constraint }> }, chosen.call, facts, system)
    : chosen.mode === 'fallback'
      ? `通用回退：${describeCall(chosen.call)}（规则未完全覆盖）`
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
      seatSummary: (['N', 'E', 'S', 'W'] as Seat[]).map((s) => ({ seat: s, shows: knowledge.bySeat[s].shows.length, denies: knowledge.bySeat[s].denies.length })),
    },
    ...(modeDetail ? { modeDetail } : {}),
    config,
    source: 'rule',
  };
  if (arbitration) decision.arbitration = arbitration;
  return decision;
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
  if (input.mode === 'selfplay' || input.userSeat === null) return () => true;
  if (input.mode === 'no-opponent') return (seat) => seat === partnerOf(input.userSeat!) || seat === input.userSeat! ? seat !== input.userSeat! : false;
  return (seat) => seat !== input.userSeat;
}

function systemForSeat(input: SessionInput, seat: Seat): LoadedSystem {
  if (input.mode === 'selfplay' || input.userSeat === null) return input.system;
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
    if (!legal.includes(call)) throw new Error(`非法叫品 ${call}（座位 ${seat}）`);
    const system = systemForSeat(input, seat);
    const decision = asUser
      ? buildUserDecision(input, system, calls, seat, call, knowledge)
      : chooseBid({ system, config: input.engineConfig, auction: calls, dealer: input.dealer, vulnerability: input.vulnerability, seat, hand: input.deal[seat], knowledge });
    const nextCalls = [...calls, call];
    const nextDecisions = [...decisions, decision];
    const nextKnowledge = asUser ? knowledge : applyInference(knowledge, decision);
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
      if (input.mode === 'no-opponent' && input.userSeat !== null && seat !== input.userSeat && seat !== partnerOf(input.userSeat)) {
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
  const facts = computeCallFacts({ auction, dealer: input.dealer, seat, system });
  let ctx = null;
  try {
    ctx = resolveContext(system, auction, input.dealer, seat);
  } catch {
    ctx = null;
  }
  const view = handView(input.deal[seat], seat);
  const evalContext = evalCtx(system, config);
  const matching = (ctx?.state.state.rules ?? []).filter((rule) => {
    if (rule.call !== call) return false;
    const conv = checkConventionEnabled(rule.convention, system);
    if (!conv.ok) return false;
    if (!evaluateWhen(rule.when, facts, { isConventionEnabled: system.isConventionEnabled, config: system.config }).ok) return false;
    return !rule.requires || evaluate(rule.requires, view, evalContext).ok;
  });
  const selected = matching.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))[0];
  const est = mergeEstablishes(knowledge.bySeat[seat]!.establishes, selected?.establishes, seat, call, auction.length);
  if (selected) {
    const alert = selected.alert?.required ? { required: true, ...(selected.alert.text ? { text: selected.alert.text } : {}) } : null;
    return {
      seat, call, mode: 'user', ruleId: selected.id,
      explain: explainOf({ explain: selected.explain, shows: selected.shows, denies: selected.denies as Array<{ constraint?: Constraint }> }, call, facts, system) || `玩家叫牌：${describeCall(call)}`,
      alert, establishes: est, candidates: [], inference: { added: [], derivedDenies: [], seatSummary: [] },
      config, source: 'user',
    };
  }
  return {
    seat, call, mode: 'undiscussed', ruleId: null,
    explain: `玩家手动叫牌：${describeCall(call)}（体系未定义该叫品）`,
    alert: null, establishes: est, candidates: [], inference: { added: [], derivedDenies: [], seatSummary: [] },
    modeDetail: { undiscussed: true }, config, source: 'user',
  };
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
