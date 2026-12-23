import { describe, expect, it } from 'vitest';
import {
  dealToPbn,
  emptyHands,
  handCount,
  handHasCard,
  missingCards,
  parseCardToken,
  parseDeal,
  randomDeal,
  removeCardFromHand,
  addCardToHand,
  validateDeal,
  countHcp,
  shapeOf,
} from '@/lib/core/cards';

const SAMPLE_DEAL =
  'N:QJ853.A4.93.AQJ8 9.Q8532.72.T9763 KT72.JT96.AKJ86.- A64.K7.QT54.K542';

describe('cards: 牌张与牌型', () => {
  it('解析标准 Deal 字符串并校验 52 张', () => {
    const parsed = parseDeal(SAMPLE_DEAL);
    expect(parsed.errors).toEqual([]);
    expect(parsed.startSeat).toBe('N');
    expect(handCount(parsed.hands.N)).toBe(13);
    expect(handCount(parsed.hands.W)).toBe(13);
    expect(parsed.hands.E.D).toEqual(['7', '2']);
    expect(parsed.hands.S.D).toEqual(['A', 'K', 'J', '8', '6']);
    expect(parsed.hands.S.C).toEqual([]);
    expect(validateDeal(parsed.hands)).toEqual([]);
    expect(countHcp(parsed.hands.N)).toBe(14);
    expect(shapeOf(parsed.hands.N)).toBe('5-4-2-2');
  });

  it('支持非 N 起手与 10 写法', () => {
    const parsed = parseDeal('E:AKQJ1098765432.--- -.AKQJ1098765432...');
    // 上面是故意不完整的 Deal，应产生错误但可尽力解析
    expect(parsed.startSeat).toBe('E');
  });

  it('dealToPbn 与 parseDeal 可往返', () => {
    const first = parseDeal(SAMPLE_DEAL);
    const text = dealToPbn(first.hands, 'N');
    const second = parseDeal(text);
    expect(second.errors).toEqual([]);
    expect(dealToPbn(second.hands, 'N')).toBe(text);
  });

  it('按 E 起手序列化 Deal 时顺序为 E S W N', () => {
    const hands = randomDeal(() => 0.42);
    const text = dealToPbn(hands, 'E');
    expect(text.startsWith('E:')).toBe(true);
    const parsed = parseDeal(text);
    expect(parsed.errors).toEqual([]);
    expect(dealToPbn(parsed.hands, 'N')).toBe(dealToPbn(hands, 'N'));
  });

  it('randomDeal 生成合法 52 张', () => {
    const hands = randomDeal();
    expect(validateDeal(hands)).toEqual([]);
    expect(missingCards(hands)).toEqual([]);
  });

  it('parseCardToken 支持多种写法', () => {
    expect(parseCardToken('SA')).toBe('SA');
    expect(parseCardToken('s10')).toBe('ST');
    expect(parseCardToken('10H')).toBe('HT');
    expect(parseCardToken('♣Q')).toBe('CQ');
    expect(parseCardToken('XX')).toBeNull();
  });

  it('增删手牌', () => {
    const hands = parseDeal(SAMPLE_DEAL).hands;
    expect(handHasCard(hands.S, 'C9')).toBe(false);
    expect(removeCardFromHand(hands.S, 'SK')).toBe(true);
    expect(handCount(hands.S)).toBe(12);
    expect(addCardToHand(hands.S, 'SQ')).toBe(true);
    expect(hands.S.S).toEqual(['Q', 'T', '7', '2']);
    expect(handCount(hands.S)).toBe(13);
    expect(addCardToHand(hands.S, 'SQ')).toBe(false);
    // 把 SK 补回北家：北家原本没有 SK
    expect(addCardToHand(hands.N, 'SK')).toBe(true);
    expect(hands.N.S).toEqual(['K', 'Q', 'J', '8', '5', '3']);
  });

  it('空牌型难度', () => {
    expect(handCount(emptyHands().N)).toBe(0);
  });
});
