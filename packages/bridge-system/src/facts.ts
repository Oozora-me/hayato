import type { Call, Suit } from '@hayato/bridge-core';
import { nextSeat, parseBid, sideOf } from '@hayato/bridge-core';
import type { CallFacts, ConfigValue, FactContext, Role } from './types';

function seatCalls(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W', seat: 'N' | 'E' | 'S' | 'W'): Array<{ call: Call; index: number }> {
  const out: Array<{ call: Call; index: number }> = [];
  for (let i = 0; i < auction.length; i += 1) {
    if (nextSeat(dealer, i) === seat) out.push({ call: auction[i]!, index: i });
  }
  return out;
}

function firstNonPassIndex(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W'): number {
  for (let i = 0; i < auction.length; i += 1) {
    if (auction[i] !== 'P') return i;
  }
  return -1;
}

function firstNonPassIndexBy(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W', seat: 'N' | 'E' | 'S' | 'W'): number {
  for (let i = 0; i < auction.length; i += 1) {
    if (auction[i] !== 'P' && nextSeat(dealer, i) === seat) return i;
  }
  return -1;
}

function computeRole(auction: readonly Call[], dealer: 'N' | 'E' | 'S' | 'W', seat: 'N' | 'E' | 'S' | 'W'): Role {
  const partner = nextSeat(seat, 2);
  const opp1 = nextSeat(seat, 1);
  const opp2 = nextSeat(seat, 3);
  const myBids = seatCalls(auction, dealer, seat).filter((c) => c.call !== 'P');
  if (myBids.length > 0) return 'rebidder';
  const first = firstNonPassIndex(auction, dealer);
  if (first < 0) return 'opener';
  const partnerFirst = firstNonPassIndexBy(auction, dealer, partner);
  const oppFirst = Math.min(
    firstNonPassIndexBy(auction, dealer, opp1) < 0 ? Infinity : firstNonPassIndexBy(auction, dealer, opp1),
    firstNonPassIndexBy(auction, dealer, opp2) < 0 ? Infinity : firstNonPassIndexBy(auction, dealer, opp2),
  );
  if (partnerFirst >= 0) {
    if (partnerFirst < oppFirst) return 'responder';
    if (partnerFirst < first) return 'responder'; // partner 先开叫、对手后争叫
    return 'advancer';
  }
  if (oppFirst < Infinity) return 'overcaller';
  return 'opener';
}

export function computeCallFacts(ctx: FactContext): CallFacts {
  const { auction, dealer, seat } = ctx;
  const partner = nextSeat(seat, 2);
  const lho = nextSeat(seat, 1);
  const rho = nextSeat(seat, 3);
  const myCalls = seatCalls(auction, dealer, seat);
  const partnerCalls = seatCalls(auction, dealer, partner);
  const rhoCalls = seatCalls(auction, dealer, rho);
  const lhoCalls = seatCalls(auction, dealer, lho);

  const partnerBids = partnerCalls.filter((c) => c.call !== 'P');
  const myBids = myCalls.filter((c) => c.call !== 'P');
  const oppBids = auction.filter((c, i) => c !== 'P' && sideOf(nextSeat(dealer, i)) !== sideOf(seat));
  const partnerLast = partnerBids[partnerBids.length - 1]?.call;
  let partnerSuit: Suit | 'none' = 'none';
  for (let i = partnerBids.length - 1; i >= 0; i -= 1) {
    const bid = parseBid(partnerBids[i]!.call);
    if (bid && bid.denom !== 'NT') {
      partnerSuit = bid.denom;
      break;
    }
  }
  const usedSuits = new Set<Suit>();
  for (const call of auction) {
    const bid = parseBid(call);
    if (bid && bid.denom !== 'NT') usedSuits.add(bid.denom);
  }
  const unbid: Suit[] = (['S', 'H', 'D', 'C'] as Suit[]).filter((s) => !usedSuits.has(s));

  const facts: CallFacts = {};
  const myRole = computeRole(auction, dealer, seat);
  const partnerRole = computeRole(auction, dealer, partner);
  facts.my_role = myRole;
  facts.partner_role = partnerRole;
  facts.passed_hand = myCalls.some((c) => c.call === 'P');
  facts.partner_passed = partnerCalls.some((c) => c.call === 'P');
  facts.partner_bid = partnerBids.length > 0;
  facts.opponent_bid = oppBids.length > 0;
  facts.my_calls = myBids.length;
  if (partnerLast) facts.partner_last_call = partnerLast;
  facts.partner_suit = partnerSuit;
  facts.unbid_suits = unbid;
  if (auction.length > 0) {
    const lastIdx = auction.length - 1;
    const last = auction[lastIdx]!;
    const lastSeat = nextSeat(dealer, lastIdx);
    facts.last_call = last;
    facts.last_call_by = lastSeat === partner ? 'partner' : 'opponent';
    facts.last_call_is_pass = last === 'P';
    facts.last_call_is_double = last === 'X' || last === 'XX';
  }
  const rhoLast = rhoCalls[rhoCalls.length - 1]?.call;
  if (rhoLast) facts.rho_last_call = rhoLast;
  const lhoLast = lhoCalls[lhoCalls.length - 1]?.call;
  if (lhoLast) facts.lho_last_call = lhoLast;

  const side = ctx.sideState;
  facts.forcing_active = (side?.forcing ?? 'none') !== 'none';
  facts.game_force_active = Boolean(side?.gameForce);
  facts.asking_pending = Boolean(side?.askingPending);
  facts.agreed_suit = side?.agreedSuit ?? 'none';
  return facts;
}

export interface WhenEvalOptions {
  isConventionEnabled?: (id: string) => boolean;
  config?: Record<string, ConfigValue>;
}

export interface WhenEvalResult {
  ok: boolean;
  reason?: string;
}

function inList(value: unknown, expected: unknown): boolean {
  if (Array.isArray(expected)) return expected.includes(value);
  return value === expected;
}

/** `when` 求值（只判叫牌事实；不参与软拟合）。失败返回首因 reason。 */
export function evaluateWhen(when: CallFacts | undefined, facts: CallFacts, opts?: WhenEvalOptions): WhenEvalResult {
  if (!when) return { ok: true };
  for (const [key, expected] of Object.entries(when)) {
    if (expected === undefined) continue;
    switch (key) {
      case 'my_role':
      case 'partner_role': {
        const actual = facts[key];
        if (!actual || !inList(actual, expected)) {
          return { ok: false, reason: `角色不满足：${key}=${String(actual)}（要求 ${JSON.stringify(expected)}）` };
        }
        break;
      }
      case 'convention_enabled': {
        const ids = Array.isArray(expected) ? expected : [expected];
        for (const id of ids) {
          if (!opts?.isConventionEnabled?.(String(id))) return { ok: false, reason: `约定叫 ${String(id)} 未启用` };
        }
        break;
      }
      case 'convention_disabled': {
        const ids = Array.isArray(expected) ? expected : [expected];
        for (const id of ids) {
          if (opts?.isConventionEnabled?.(String(id))) return { ok: false, reason: `约定叫 ${String(id)} 已启用（要求关闭）` };
        }
        break;
      }
      case 'config': {
        const cfg = expected as Record<string, ConfigValue>;
        for (const [k, v] of Object.entries(cfg)) {
          if (!opts || opts.config?.[k] !== v) return { ok: false, reason: `体系配置不满足：${k}=${String(opts?.config?.[k])}（要求 ${String(v)}）` };
        }
        break;
      }
      case 'unbid_suits': {
        const wanted = expected as Suit[];
        const actual = facts.unbid_suits ?? [];
        if (!wanted.every((s) => actual.includes(s))) return { ok: false, reason: `未叫花色不满足（当前未叫：${actual.join('') || '无'}）` };
        break;
      }
      case 'all': {
        for (const sub of expected as CallFacts[]) {
          const r = evaluateWhen(sub, facts, opts);
          if (!r.ok) return r;
        }
        break;
      }
      case 'any': {
        const list = expected as CallFacts[];
        if (list.length === 0) return { ok: false, reason: 'any 为空' };
        let firstReason: string | undefined;
        let matched = false;
        for (const sub of list) {
          const r = evaluateWhen(sub, facts, opts);
          if (r.ok) {
            matched = true;
            break;
          }
          if (firstReason === undefined) firstReason = r.reason;
        }
        if (!matched) return { ok: false, reason: firstReason ?? 'any 未满足' };
        break;
      }
      case 'not': {
        const r = evaluateWhen(expected as CallFacts, facts, opts);
        if (r.ok) return { ok: false, reason: 'not 条件被满足（应不满足）' };
        break;
      }
      default: {
        const actual = (facts as unknown as Record<string, unknown>)[key];
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          return { ok: false, reason: `${key} 不满足：实际 ${JSON.stringify(actual)}，要求 ${JSON.stringify(expected)}` };
        }
      }
    }
  }
  return { ok: true };
}
