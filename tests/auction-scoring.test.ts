import { describe, expect, it } from 'vitest';
import {
  dealerForBoardNo,
  deriveContract,
  formatContract,
  formatContractTag,
  isAuctionComplete,
  parseCallToken,
  parseContractTag,
  parseSeatToken,
  vulnerabilityForBoardNo,
  normalizeVulnerability,
  ALL_BIDS,
} from '@/lib/core/auction';
import { scoreContract, scoreDiffToImps } from '@/lib/core/scoring';
import type { AuctionCall } from '@/lib/core/types';

const calls = (...list: string[]): AuctionCall[] => list.map((call) => ({ call }));

describe('auction: 叫品解析', () => {
  it('解析各种叫品写法', () => {
    expect(parseCallToken('Pass')).toEqual({ call: 'Pass' });
    expect(parseCallToken('P')).toEqual({ call: 'Pass' });
    expect(parseCallToken('X')).toEqual({ call: 'X' });
    expect(parseCallToken('XX')).toEqual({ call: 'XX' });
    expect(parseCallToken('1S')).toEqual({ call: '1S' });
    expect(parseCallToken('3nt')).toEqual({ call: '3NT' });
    expect(parseCallToken('4♥')).toEqual({ call: '4H' });
    expect(parseCallToken('7NT!')).toEqual({ call: '7NT', suffix: '!' });
    expect(parseCallToken('2C?')).toEqual({ call: '2C', suffix: '?' });
    expect(parseCallToken('3H=2=')).toEqual({ call: '3H', noteRef: 2 });
    expect(parseCallToken('Pass=1=')).toEqual({ call: 'Pass', noteRef: 1 });
    expect(parseCallToken('1C$7')).toEqual({ call: '1C', nags: [7] });
    expect(parseCallToken('^I2S')).toEqual({ call: '2S', irregular: '^I' });
    expect(parseCallToken('Dbl')).toEqual({ call: 'X' });
    expect(parseCallToken('Rdbl')).toEqual({ call: 'XX' });
    expect(parseCallToken('foo')).toBeNull();
  });

  it('35 个叫品', () => {
    expect(ALL_BIDS.length).toBe(35);
    expect(ALL_BIDS[0]).toBe('1C');
    expect(ALL_BIDS[34]).toBe('7NT');
  });

  it('合约标签解析与格式化', () => {
    expect(parseContractTag('4SX')).toEqual({ level: 4, denom: 'S', doubled: 1 });
    expect(parseContractTag('6NTXX')).toEqual({ level: 6, denom: 'NT', doubled: 2 });
    expect(parseContractTag('Pass')).toBeNull();
    expect(formatContractTag({ level: 3, denom: 'NT', doubled: 0 })).toBe('3NT');
    expect(formatContract({ level: 2, denom: 'H', doubled: 2 })).toBe('2♥XX');
  });

  it('方位与局况', () => {
    expect(parseSeatToken('2')).toBe('E');
    expect(parseSeatToken('w')).toBe('W');
    expect(parseSeatToken('x')).toBeNull();
    expect(normalizeVulnerability('Both')).toBe('All');
    expect(normalizeVulnerability('N-S')).toBe('NS');
    expect(normalizeVulnerability('Love')).toBe('None');
  });
});

describe('auction: 标准 16 副牌循环', () => {
  it('发牌人与局况符合 WBF 标准', () => {
    expect(dealerForBoardNo(1)).toBe('N');
    expect(dealerForBoardNo(2)).toBe('E');
    expect(dealerForBoardNo(4)).toBe('W');
    expect(dealerForBoardNo(5)).toBe('N');
    expect(dealerForBoardNo(17)).toBe('N');
    expect(vulnerabilityForBoardNo(1)).toBe('None');
    expect(vulnerabilityForBoardNo(2)).toBe('NS');
    expect(vulnerabilityForBoardNo(3)).toBe('EW');
    expect(vulnerabilityForBoardNo(4)).toBe('All');
    expect(vulnerabilityForBoardNo(9)).toBe('EW');
    expect(vulnerabilityForBoardNo(13)).toBe('All');
    expect(vulnerabilityForBoardNo(16)).toBe('EW');
    expect(vulnerabilityForBoardNo(17)).toBe('None');
  });
});

describe('auction: 定约与庄家推导', () => {
  it('1S - 4S，北开叫，庄家为北', () => {
    const r = deriveContract(calls('1S', 'Pass', '4S', 'Pass', 'Pass', 'Pass'), 'N');
    expect(r).toMatchObject({ level: 4, denom: 'S', doubled: 0, declarer: 'N', declarerSide: 'NS' });
  });

  it('庄家是最先叫出最终定约花色的一方', () => {
    // E 开叫 1H，S 叫 1S，W Pass，N 加叫 4S → 庄家是 S
    const r = deriveContract(calls('1H', '1S', 'Pass', '4S', 'Pass', 'Pass', 'Pass'), 'E');
    expect(r?.declarer).toBe('S');
    expect(r?.level).toBe(4);
  });

  it('同一方都叫过该花色时取最先叫的人', () => {
    // N: 1C, E: Pass, S: 1S, W: Pass, N: 4S → 庄家 S
    const r = deriveContract(calls('1C', 'Pass', '1S', 'Pass', '4S', 'Pass', 'Pass', 'Pass'), 'N');
    expect(r?.declarer).toBe('S');
  });

  it('加倍与再加倍', () => {
    const r = deriveContract(calls('1NT', 'X', 'XX', 'Pass', 'Pass', 'Pass'), 'N');
    expect(r).toMatchObject({ level: 1, denom: 'NT', doubled: 2, declarer: 'N' });
  });

  it('全部 Pass 返回 null', () => {
    expect(deriveContract(calls('Pass', 'Pass', 'Pass', 'Pass'), 'N')).toBeNull();
  });

  it('完整叫牌判断', () => {
    expect(isAuctionComplete(calls('Pass', 'Pass', 'Pass', 'Pass'))).toBe(true);
    expect(isAuctionComplete(calls('1S', 'Pass', 'Pass'))).toBe(false);
    expect(isAuctionComplete(calls('1S', 'Pass', 'Pass', 'Pass'))).toBe(true);
    expect(isAuctionComplete(calls('1S', 'X', 'Pass', 'Pass'))).toBe(false);
    expect(isAuctionComplete(calls('1S', 'X', 'Pass', 'Pass', 'Pass'))).toBe(true);
  });
});

describe('scoring: 复式桥牌计分', () => {
  const score = (level: number, denom: 'C' | 'D' | 'H' | 'S' | 'NT', doubled: 0 | 1 | 2, side: 'NS' | 'EW', vul: 'None' | 'NS' | 'EW' | 'All', tricks: number) =>
    scoreContract({ level, denom, doubled, declarerSide: side, vulnerable: vul, tricks });

  it('常见成约分数', () => {
    expect(score(4, 'S', 0, 'NS', 'None', 10).declarerScore).toBe(420);
    expect(score(4, 'S', 0, 'NS', 'NS', 10).declarerScore).toBe(620);
    expect(score(4, 'S', 0, 'NS', 'EW', 10).declarerScore).toBe(420);
    expect(score(3, 'NT', 0, 'NS', 'None', 9).declarerScore).toBe(400);
    expect(score(3, 'NT', 0, 'NS', 'NS', 10).declarerScore).toBe(630);
    expect(score(6, 'H', 0, 'NS', 'NS', 12).declarerScore).toBe(1430);
    expect(score(6, 'H', 0, 'NS', 'None', 12).declarerScore).toBe(980);
    expect(score(7, 'NT', 0, 'NS', 'All', 13).declarerScore).toBe(2220);
    expect(score(7, 'S', 0, 'NS', 'None', 13).declarerScore).toBe(1510);
    expect(score(2, 'S', 0, 'NS', 'None', 10).declarerScore).toBe(170);
    expect(score(1, 'NT', 0, 'NS', 'None', 8).declarerScore).toBe(120);
  });

  it('加倍 / 再加倍', () => {
    expect(score(4, 'S', 1, 'NS', 'None', 10).declarerScore).toBe(590);
    expect(score(4, 'S', 1, 'NS', 'NS', 10).declarerScore).toBe(790);
    expect(score(1, 'NT', 1, 'NS', 'None', 7).declarerScore).toBe(180);
    expect(score(1, 'NT', 2, 'NS', 'None', 7).declarerScore).toBe(560);
  });

  it('宕分', () => {
    expect(score(4, 'S', 0, 'NS', 'None', 9).declarerScore).toBe(-50);
    expect(score(4, 'S', 0, 'NS', 'NS', 9).declarerScore).toBe(-100);
    expect(score(4, 'S', 1, 'NS', 'None', 9).declarerScore).toBe(-100);
    expect(score(4, 'S', 1, 'NS', 'None', 8).declarerScore).toBe(-300);
    expect(score(4, 'S', 1, 'NS', 'None', 7).declarerScore).toBe(-500);
    expect(score(4, 'S', 1, 'NS', 'None', 6).declarerScore).toBe(-800);
    expect(score(4, 'S', 1, 'NS', 'NS', 7).declarerScore).toBe(-800);
    expect(score(4, 'S', 1, 'NS', 'NS', 6).declarerScore).toBe(-1100);
    expect(score(4, 'S', 2, 'NS', 'None', 7).declarerScore).toBe(-1000);
  });

  it('EW 庄家时 NS 分数相反', () => {
    const r = score(4, 'S', 0, 'EW', 'EW', 10);
    expect(r.declarerScore).toBe(620);
    expect(r.nsScore).toBe(-620);
  });

  it('IMP 换算', () => {
    expect(scoreDiffToImps(0)).toBe(0);
    expect(scoreDiffToImps(10)).toBe(0);
    expect(scoreDiffToImps(20)).toBe(1);
    expect(scoreDiffToImps(50)).toBe(2);
    expect(scoreDiffToImps(420)).toBe(9);
    expect(scoreDiffToImps(-620)).toBe(-12);
    expect(scoreDiffToImps(1500)).toBe(17);
  });
});
