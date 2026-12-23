import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseScreenshot } from '@/lib/server/vision';

function fullDeal(): Record<string, Record<string, string>> {
  const deck: { s: string; r: string }[] = [];
  for (const s of 'SHDC') for (const r of 'AKQJT98765432') deck.push({ s, r });
  const seats = ['N', 'E', 'S', 'W'];
  const hands: Record<string, Record<string, string>> = {
    N: { S: '', H: '', D: '', C: '' },
    E: { S: '', H: '', D: '', C: '' },
    S: { S: '', H: '', D: '', C: '' },
    W: { S: '', H: '', D: '', C: '' },
  };
  deck.forEach((c, i) => {
    hands[seats[i % 4]!]![c.s] += c.r;
  });
  return hands;
}

function stubModel(content: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] }),
    })),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('vision.parseScreenshot', () => {
  it('把模型返回的手牌/定约/叫牌转换为可解析的 PBN', async () => {
    const payload = {
      boards: [
        {
          boardNo: 3,
          dealer: 'S',
          vul: 'Both',
          contract: '3NTX',
          declarer: 'W',
          result: 8,
          hands: fullDeal(),
          auction: ['Pass', '1NT', 'X', 'Pass', 'Pass', 'Pass'],
          confidence: 'high',
        },
      ],
    };
    stubModel('```json\n' + JSON.stringify(payload) + '\n```');
    const result = await parseScreenshot({ image: 'data:image/png;base64,AAAA', apiKey: 'test-key' });
    expect(result.boards).toHaveLength(1);
    const board = result.boards[0]!;
    expect(board.issues).toEqual([]);
    expect(board.vulnerable).toBe('All');
    expect(board.contract).toBe('3NTX');
    expect(board.declarer).toBe('W');
    expect(board.result).toBe(8);
    expect(board.auctionIncluded).toBe(true);
    expect(board.pbn).toContain('[Deal "N:');
    expect(board.pbn).toContain('[Contract "3NTX"]');
    expect(board.pbn).toContain('[Auction "S"]');
  });

  it('手牌不完整时给出问题列表且不生成 PBN', async () => {
    const hands = fullDeal();
    hands.W!.S = '32';
    hands.W!.H = '42';
    hands.W!.D = '43';
    hands.W!.C = '85432';
    stubModel(JSON.stringify({ boards: [{ boardNo: 1, hands, confidence: 'low' }] }));
    const result = await parseScreenshot({ image: 'data:image/png;base64,AAAA', apiKey: 'test-key' });
    const board = result.boards[0]!;
    expect(board.pbn).toBeNull();
    expect(board.issues.some((i) => i.includes('应为 13 张'))).toBe(true);
    expect(board.issues.some((i) => i.includes('重复'))).toBe(true);
  });

  it('模型返回非 JSON 时抛出可读错误', async () => {
    stubModel('抱歉，我无法识别这张图片。');
    await expect(parseScreenshot({ image: 'data:image/png;base64,AAAA', apiKey: 'test-key' })).rejects.toMatchObject({
      code: 'BAD_MODEL_OUTPUT',
    });
  });
});
