import { describe, expect, it } from 'vitest';
import {
  ALL_BIDS, auctionState, bidRank, contractLabel, createRng, dealToPbn, deriveContract,
  emptyDeal, fullDeck, handHcp, impsForDiff, isAuctionEnded, isLegalAuction, legalCalls,
  parseCard, parseContract, parseDealPbn, parseHand, randomDeal, scoreContract, shapeOf,
  shuffle, uniformInt, validateDeal, type Call, type Deal, type Seat,
} from '../src';

const mkSeat = (seat: Seat): Deal[Seat] => ({ S: [], H: [], D: [], C: [] });

describe('cards & pbn', () => {
  it('parses card tokens', () => {
    expect(parseCard('SA')).toBe('SA');
    expect(parseCard('s10')).toBe('ST');
    expect(parseCard('10S')).toBe('ST');
    expect(parseCard('♠A')).toBe('SA');
    expect(parseCard('ZZ')).toBeNull();
  });

  it('parses and formats hands and deals', () => {
    const h = parseHand('AJ.T98.Q42.KQJ5');
    expect(h.S).toEqual(['A', 'J']);
    expect(handHcp(h)).toBe(13);
    expect(shapeOf(h)).toBe('4-3-3-2');
    expect(() => parseHand('AJ.AJ.T98.Q42.KQJ5')).toThrow();
    expect(() => parseHand('ZZ.T98.Q42.KQJ5')).toThrow();
  });

  it('round-trips random deals through PBN', () => {
    const rng = createRng('core-test');
    for (let i = 0; i < 20; i += 1) {
      const deal = randomDeal(rng.fork(`d${i}`));
      expect(validateDeal(deal)).toEqual([]);
      const pbn = dealToPbn(deal);
      const parsed = parseDealPbn(pbn);
      expect(parsed.errors).toEqual([]);
      expect(parsed.deal).toEqual(deal);
    }
    expect(fullDeck()).toHaveLength(52);
  });

  it('is deterministic for a seed', () => {
    const a = shuffle(createRng('x'), fullDeck());
    const b = shuffle(createRng('x'), fullDeck());
    expect(a).toEqual(b);
    const rng = createRng('x');
    expect(uniformInt(rng, 10)).toBe(uniformInt(createRng('x'), 10));
  });
});

describe('auction legality & contract', () => {
  it('orders bids and ranks', () => {
    expect(ALL_BIDS).toHaveLength(35);
    expect(bidRank('1C')).toBe(1);
    expect(bidRank('1NT')).toBe(5);
    expect(bidRank('7NT')).toBe(35);
  });

  it('computes legal calls with X/XX', () => {
    expect(legalCalls([], 'N')).toContain('1C');
    const after1S: Call[] = ['1S'];
    const east = legalCalls(after1S, 'E');
    expect(east[0]).toBe('P');
    expect(east).toContain('X');
    expect(east).not.toContain('1S');
    expect(east).toContain('2C');
    const afterDouble: Call[] = ['1S', 'X'];
    expect(legalCalls(afterDouble, 'S')).toContain('XX');
    expect(legalCalls(['1S', 'P'], 'S')).not.toContain('X');
    expect(legalCalls(['1S', 'P', 'P', 'P'], 'N')).toEqual([]);
  });

  it('detects ended auctions and validates legality', () => {
    expect(isAuctionEnded(['P', 'P', 'P', 'P'])).toBe(true);
    expect(isAuctionEnded(['P', 'P', 'P'])).toBe(false);
    expect(isAuctionEnded(['1C', 'P', 'P', 'P'])).toBe(true);
    expect(isAuctionEnded(['1C', 'P', 'P'])).toBe(false);
    expect(isLegalAuction(['1C', 'X', 'P', 'XX'], 'N')).toBe(false);
    expect(isLegalAuction(['1C', 'P', '1H', 'P', '2H', 'P', '4H', 'P', 'P', 'P'], 'N')).toBe(true);
    expect(isLegalAuction(['1C', 'X', '1C'], 'N')).toBe(false);
    expect(isLegalAuction(['P', 'P', 'P', 'P', '1C'], 'N')).toBe(false);
  });

  it('derives contract and declarer', () => {
    expect(deriveContract(['P', 'P', 'P', 'P'], 'N')).toBeNull();
    const c = deriveContract(['1S', 'P', '2S', 'P', '4S', 'P', 'P', 'P'], 'N');
    expect(c).toEqual({ level: 4, denom: 'S', doubled: 0, declarer: 'N' });
    const nt = deriveContract(['1NT', 'P', '3NT', 'P', 'P', 'P'], 'E');
    expect(nt?.declarer).toBe('E');
    const dbl = deriveContract(['1S', 'X', 'XX', 'P', 'P', 'P'], 'N');
    expect(dbl).toMatchObject({ level: 1, denom: 'S', doubled: 2, declarer: 'N' });
    expect(contractLabel({ level: 6, denom: 'H', doubled: 1, declarer: 'S' })).toBe('6♥X');
    expect(parseContract('6♥X', 'S')).toEqual({ level: 6, denom: 'H', doubled: 1, declarer: 'S' });
  });

  it('auctionState exposes turn and doubling', () => {
    const st = auctionState(['1NT', 'P', '2C'], 'N');
    expect(st.turn).toBe('W');
    expect(st.lastBid).toBe('2C');
    expect(st.ended).toBe(false);
  });
});

describe('scoring & imps', () => {
  it('scores made contracts', () => {
    const part = scoreContract({ contract: { level: 2, denom: 'S', doubled: 0, declarer: 'S' }, tricks: 8, vulnerability: 'None' });
    expect(part.declarerScore).toBe(110);
    expect(part.nsScore).toBe(110);
    const game = scoreContract({ contract: { level: 4, denom: 'S', doubled: 0, declarer: 'N' }, tricks: 10, vulnerability: 'None' });
    expect(game.declarerScore).toBe(420);
    const slam = scoreContract({ contract: { level: 6, denom: 'NT', doubled: 0, declarer: 'S' }, tricks: 12, vulnerability: 'All' });
    expect(slam.declarerScore).toBe(1440);
  });

  it('scores doubled and undertricks', () => {
    const down2 = scoreContract({ contract: { level: 4, denom: 'S', doubled: 0, declarer: 'S' }, tricks: 8, vulnerability: 'NS' });
    expect(down2.declarerScore).toBe(-200);
    const dblDown3 = scoreContract({ contract: { level: 3, denom: 'NT', doubled: 1, declarer: 'E' }, tricks: 6, vulnerability: 'None' });
    expect(dblDown3.declarerScore).toBe(-500);
    expect(dblDown3.nsScore).toBe(500);
    const dblMade = scoreContract({ contract: { level: 1, denom: 'S', doubled: 1, declarer: 'N' }, tricks: 7, vulnerability: 'None' });
    expect(dblMade.declarerScore).toBe(160);
  });

  it('converts score diffs to imps', () => {
    expect(impsForDiff(0)).toBe(0);
    expect(impsForDiff(19)).toBe(0);
    expect(impsForDiff(20)).toBe(1);
    expect(impsForDiff(50)).toBe(2);
    expect(impsForDiff(-400)).toBeLessThan(0);
    expect(impsForDiff(4000)).toBe(24);
  });

  it('parts add up', () => {
    const r = scoreContract({ contract: { level: 4, denom: 'H', doubled: 2, declarer: 'S' }, tricks: 11, vulnerability: 'EW' });
    const sum = Object.values(r.parts).reduce((a, b) => a + b, 0);
    expect(sum).toBe(r.declarerScore);
  });
});
