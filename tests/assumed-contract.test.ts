import { describe, expect, it } from 'vitest';
import { parsePbn } from '@/lib/core/pbn';
import { resolveContract, resolveResult } from '@/lib/core/board';
import { buildPlayLine } from '@/lib/core/play-line';
import {
  applyAssumedContract,
  assumedContractLabel,
  contractFromDdCell,
} from '@/lib/core/assumed-contract';

const DEAL = 'N:QJ853.A4.93.AQJ8 9.Q8532.72.T9763 KT72.JT96.AKJ86.- A64.K7.QT54.K542';

function noAuctionBoard() {
  return parsePbn(`[Board "1"]\n[Dealer "N"]\n[Vulnerable "None"]\n[Deal "${DEAL}"]\n*`).boards[0]!;
}

describe('assumed-contract: 从双明手表格点击开始分析', () => {
  it('由墩数推导刚好做成的定约阶数：13 墩 → 7、11 墩 → 5、低于 7 墩 → 1', () => {
    expect(contractFromDdCell({ denom: 'NT', declarer: 'N', tricks: 13 })).toEqual({ level: 7, denom: 'NT', declarer: 'N' });
    expect(contractFromDdCell({ denom: 'S', declarer: 'S', tricks: 11 })).toEqual({ level: 5, denom: 'S', declarer: 'S' });
    expect(contractFromDdCell({ denom: 'H', declarer: 'E', tricks: 2 }).level).toBe(1);
    expect(contractFromDdCell({ denom: 'D', declarer: 'W', tricks: 20 }).level).toBe(7);
    expect(assumedContractLabel({ level: 7, denom: 'NT', declarer: 'N' })).toBe('7NT');
  });

  it('没有叫牌过程的牌局也能套用假设定约：庄家/首攻推导正确，不修改原对象', () => {
    const board = noAuctionBoard();
    expect(resolveContract(board).contract).toBeNull();
    const assumed = contractFromDdCell({ denom: 'NT', declarer: 'N', tricks: 13 });
    const next = applyAssumedContract(board, assumed);
    const resolved = resolveContract(next);
    expect(resolved.contract).toMatchObject({ level: 7, denom: 'NT', doubled: 0 });
    expect(resolved.declarer).toBe('N');
    expect(next.playStart).toBe('E');
    expect(next.play).toHaveLength(0);
    const position = buildPlayLine(next, []);
    expect(position.toPlay).toBe('E');
    expect(position.legal.length).toBeGreaterThan(0);
    // 原牌局不受影响
    expect(resolveContract(board).contract).toBeNull();
    const south = applyAssumedContract(board, contractFromDdCell({ denom: 'NT', declarer: 'S', tricks: 13 }));
    expect(south.playStart).toBe('W');
    expect(board.playStart).toBe('E');
  });

  it('clear：传入 null 原样返回', () => {
    const board = noAuctionBoard();
    expect(applyAssumedContract(board, null)).toBe(board);
  });

  it('覆盖原有叫牌/出牌/结果：假设定约优先，并清空原出牌线与结果标签', () => {
    const board = parsePbn(`[Board "1"]\n[Dealer "N"]\n[Deal "${DEAL}"]\n[Contract "4S"]\n[Declarer "N"]\n[Result "10"]\n*`).boards[0]!;
    board.play = [{ card: 'S2', index: 0 } as never];
    board.playStart = 'E';
    const next = applyAssumedContract(board, contractFromDdCell({ denom: 'H', declarer: 'S', tricks: 10 }));
    expect(resolveContract(next).contract).toMatchObject({ level: 4, denom: 'H' });
    expect(resolveContract(next).declarer).toBe('S');
    expect(next.play).toHaveLength(0);
    expect(next.playStart).toBe('W');
    expect(next.tags.Result).toBeUndefined();
    expect(resolveResult(next).tricks).toBeNull();
  });
});
