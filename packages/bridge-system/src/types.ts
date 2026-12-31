import type { Call, Suit, Vulnerability } from '@hayato/bridge-core';
import type { Constraint } from '@hayato/bridge-constraints';

export type ConfigValue = boolean | number | string;

export interface ConventionDef {
  name: string;
  description?: string;
  enabled: boolean;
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

export interface SysRule {
  id: string;
  priority?: number;
  when?: CallFacts;
  requires?: Constraint;
  call: Call;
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

/** CallFacts / 事实上下文（见 L04 §4） */
export type Role = 'opener' | 'responder' | 'overcaller' | 'advancer' | 'rebidder';

export interface CallFacts {
  my_role?: Role | Role[];
  partner_role?: Role | Role[];
  passed_hand?: boolean;
  partner_passed?: boolean;
  partner_bid?: boolean;
  opponent_bid?: boolean;
  my_calls?: number;
  partner_last_call?: Call;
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
  convention_enabled?: string | string[];
  convention_disabled?: string | string[];
  config?: Record<string, ConfigValue>;
  all?: CallFacts[];
  any?: CallFacts[];
  not?: CallFacts;
}

export interface SideState {
  forcing?: 'none' | 'one_round' | 'game';
  gameForce?: boolean;
  askingPending?: boolean;
  agreedSuit?: Suit | null;
}

export interface FactContext {
  auction: readonly Call[];
  dealer: SeatLike;
  seat: SeatLike;
  system: LoadedSystem;
  sideState?: SideState;
}
