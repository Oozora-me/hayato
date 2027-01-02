import type { Call, Suit, Vulnerability } from '@hayato/bridge-core';
import type { Constraint } from '@hayato/bridge-constraints';

export type ConfigValue = boolean | number | string;

export interface ConventionDef {
  name: string;
  description?: string;
  enabled: boolean;
  /** 关闭后的自然替代策略：'rules'（默认，必须有同叫品非约定替代或 convention_disabled 规则）；'none' 允许无替代 */
  fallback?: 'rules' | 'none';
}

export interface DenySpec {
  text?: string;
  constraint?: Constraint;
  strength?: 'strong' | 'soft';
}

export interface AlertSpec {
  required: boolean;
  text?: string;
}

export interface EstablishSpec {
  forcing?: 'none' | 'one_round' | 'game';
  gameForce?: boolean;
  agreedSuit?: Suit | 'bid';
  asking?: string;
  answers?: string;
}

export type ActionTarget = 'partner_suit' | 'my_suit' | 'agreed_suit';

export type RuleAction =
  | { kind: 'raise'; target?: ActionTarget; level?: number }
  | { kind: 'bid'; suit: Suit | 'NT' | ActionTarget | 'unbid' | 'cue'; level?: number }
  | { kind: 'cheapest'; strains?: Array<Suit | 'NT'>; minLevel?: number }
  | { kind: 'cue' };

export interface SysRule {
  id: string;
  priority?: number;
  when?: CallFacts;
  requires?: Constraint;
  /** 与 action 二选一（必须且只能有一个） */
  call?: Call;
  action?: RuleAction;
  shows?: Constraint;
  denies?: DenySpec[];
  alert?: AlertSpec;
  establishes?: EstablishSpec;
  convention?: string;
  explain?: string;
  derivedDenies?: 'strong' | 'soft' | 'off';
  children?: ChildRef[];
}

export type ChildRef = string;

export interface SysState {
  id: string;
  pattern: string;
  /** 状态守卫（facts）：不满足则跳过该状态 */
  when?: CallFacts;
  /** 同 pattern 特异性时的状态优先级（大者优先；默认 0） */
  priority?: number;
  description?: string;
  coverage?: 'exhaustive' | 'partial';
  rules: SysRule[];
}

export interface SysTree {
  id: string;
  title?: string;
  description?: string;
  states: SysState[];
}

export interface SysTemplate {
  title?: string;
  states: SysState[];
}

export interface SystemDoc {
  schemaVersion: 1;
  id: string;
  name: string;
  description?: string;
  version: number;
  config: Record<string, ConfigValue>;
  conventions: Record<string, ConventionDef>;
  namedConstraints: Record<string, Constraint>;
  trees: SysTree[];
  sharedTrees: Record<string, SysTemplate>;
}

export interface Issue {
  code: string;
  severity: 'error' | 'warn';
  path: string;
  message: string;
  stateId?: string;
  ruleId?: string;
}

export interface ValidationReport {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
  stats: { states: number; rules: number; conventions: number; templates: number };
}

export interface SystemOverrides {
  config?: Partial<Record<string, ConfigValue>>;
  conventions?: Record<string, boolean>;
}

export interface LoadedState {
  id: string;
  treeId: string;
  state: SysState;
  compiled: CompiledPattern[];
  template?: string;
}

export interface ResolvedContext {
  state: LoadedState;
  alternatives: LoadedState[];
  stateKey: string;
  facts: CallFacts;
  trace?: ResolvedContextTrace;
}

export interface ResolvedContextTrace {
  patternSpecificity: number;
  statePriority: number;
}

export interface LoadedSystem {
  doc: SystemDoc;
  version: number;
  config: Record<string, ConfigValue>;
  conventions: Record<string, ConventionDef>;
  configDigest: string;
  states: readonly LoadedState[];
  rulesById: ReadonlyMap<string, { rule: SysRule; state: LoadedState }>;
  isConventionEnabled(id: string): boolean;
  resolveContext(auction: readonly Call[], dealer: SeatLike, seat: SeatLike): ResolvedContext | null;
}

export type SeatLike = 'N' | 'E' | 'S' | 'W';

export type { Call, Suit, Vulnerability, Constraint };

export class SystemFormatError extends Error {
  issues: Issue[];
  constructor(message: string, issues: Issue[] = []) {
    super(message);
    this.name = 'SystemFormatError';
    this.issues = issues;
  }
}

export class SystemLoadError extends Error {
  issues: Issue[];
  constructor(message: string, issues: Issue[]) {
    super(message);
    this.name = 'SystemLoadError';
    this.issues = issues;
  }
}

export interface CompiledAlt {
  tokens: Array<{ kind: 'call' | 'any'; call?: Call; literal?: boolean }>;
  anchored: boolean;
  literalCount: number;
  quantifier?: { op: '<' | '<=' | '>' | '>='; bid: Call };
}

export interface CompiledPattern {
  source: string;
  alternatives: CompiledAlt[];
}

/** CallFacts / 事实上下文（见 L04 §4，v2 扩展见 08-v2-refactor-design §3.1） */
export type Role = 'opener' | 'responder' | 'overcaller' | 'advancer' | 'rebidder';
export type Phase = 'opening' | 'response' | 'rebid' | 'later';

export interface CallFacts {
  my_role?: Role | Role[];
  partner_role?: Role | Role[];
  passed_hand?: boolean;
  partner_passed?: boolean;
  partner_bid?: boolean;
  opponent_bid?: boolean;
  my_calls?: number;
  partner_last_call?: Call | Call[];
  partner_suit?: Suit | 'none';
  last_call?: Call;
  last_call_by?: 'partner' | 'opponent';
  last_call_is_pass?: boolean;
  last_call_is_double?: boolean;
  rho_last_call?: Call;
  lho_last_call?: Call;
  unbid_suits?: Suit[];
  forcing_active?: boolean;
  game_force_active?: boolean;
  asking_pending?: boolean;
  agreed_suit?: Suit | 'none';
  asking_convention?: string;
  convention_enabled?: string | string[];
  convention_disabled?: string | string[];
  config?: Record<string, ConfigValue>;
  all?: CallFacts[];
  any?: CallFacts[];
  not?: CallFacts;
  // ---- facts v2 ----
  my_last_call?: Call;
  my_suit?: Suit | 'none';
  my_first_call?: Call;
  my_first_suit?: Suit | 'none';
  partner_first_call?: Call;
  partner_first_suit?: Suit | 'none';
  partner_last_suit?: Suit | 'none';
  partner_opened?: boolean;
  partner_opened_suit?: Suit | 'none';
  i_opened?: boolean;
  opening_side?: 'ours' | 'theirs' | 'none';
  opp_last_call?: Call;
  opp_suit?: Suit | 'none';
  opp_first_suit?: Suit | 'none';
  opp_high_level?: number;
  highest_bid?: Call;
  highest_bid_level?: number;
  highest_bid_suit?: Suit | 'NT' | 'none';
  highest_bid_by?: 'ours' | 'theirs' | 'none';
  phase?: Phase;
}

export interface SideState {
  forcing?: 'none' | 'one_round' | 'game';
  gameForce?: boolean;
  askingPending?: boolean;
  /** 待答叫的约定名（如 rkcb / blackwood） */
  asking?: string;
  agreedSuit?: Suit | null;
}

export interface FactContext {
  auction: readonly Call[];
  dealer: SeatLike;
  seat: SeatLike;
  system: LoadedSystem;
  sideState?: SideState;
}
