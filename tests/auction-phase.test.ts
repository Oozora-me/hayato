import { describe, expect, it } from 'vitest';
import { classifyAuctionPhase } from '@/components/systems/auction-phase';

/**
 * 需求对应：D9（体系浏览按叫牌阶段分组）。
 */
describe('classifyAuctionPhase (D9)', () => {
  it('把开叫、应叫、再叫、再应叫和争叫分开', () => {
    expect(classifyAuctionPhase('?')).toBe('opening');
    expect(classifyAuctionPhase('1H - P - ?')).toBe('response');
    expect(classifyAuctionPhase('1C - P - 1H - P - ?')).toBe('rebid');
    expect(classifyAuctionPhase('1C - P - 1H - P - 1NT - P - ?')).toBe('reresponse');
    expect(classifyAuctionPhase('1C - 1H - ?')).toBe('competitive');
    expect(classifyAuctionPhase('1NT - P - 2C - P - ?')).toBe('rebid');
    expect(classifyAuctionPhase('1H - P - 2C - 2S - ?')).toBe('competitive');
    expect(classifyAuctionPhase('1S - ?')).toBe('competitive');
    expect(classifyAuctionPhase('1C - P - P - ?')).toBe('competitive');
    expect(classifyAuctionPhase('(3C|3D|3H|3S) - ?')).toBe('competitive');
    expect(classifyAuctionPhase('3H - P - ?')).toBe('response');
    expect(classifyAuctionPhase('4H - P - ?')).toBe('response');
  });
});
