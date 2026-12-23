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

let calls: { url: string; init?: RequestInit; body?: Record<string, unknown> }[] = [];

function stubModelSequence(contents: string[]) {
  calls = [];
  let index = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ url, init, body });
      const content = contents[Math.min(index, contents.length - 1)]!;
      index += 1;
      if (content === '__HTTP_400__') {
        return {
          ok: false,
          status: 400,
          text: async () => JSON.stringify({ error: { message: 'max_tokens参数非法：限制数值范围[1,1024]' } }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content } }] }),
      };
    }),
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
    stubModelSequence(['```json\n' + JSON.stringify(payload) + '\n```']);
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

  it('请求体的 max_tokens 不超过 1024（避免 glm-4v-flash HTTP 400）', async () => {
    const payload = {
      boards: [{ boardNo: 1, hands: fullDeal(), confidence: 'high' }],
    };
    stubModelSequence([JSON.stringify(payload)]);
    await parseScreenshot({
      image: 'data:image/png;base64,AAAA',
      apiKey: 'test-key',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-4v-flash',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://open.bigmodel.cn/api/paas/v4/chat/completions');
    expect(calls[0]!.body?.model).toBe('glm-4v-flash');
    expect(calls[0]!.body?.max_tokens).toBe(1024);
    expect(Number(calls[0]!.body?.max_tokens)).toBeLessThanOrEqual(1024);
  });

  it('模型直接返回顶层数组时也能解析', async () => {
    const payload = [{ boardNo: 1, hands: fullDeal(), confidence: 'high' }];
    stubModelSequence([JSON.stringify(payload)]);
    const result = await parseScreenshot({ image: 'data:image/png;base64,AAAA', apiKey: 'test-key' });
    expect(result.boards[0]!.pbn).not.toBeNull();
  });

  it('手牌不完整时给出问题列表且不生成 PBN', async () => {
    const hands = fullDeal();
    hands.W!.S = '32';
    hands.W!.H = '42';
    hands.W!.D = '43';
    hands.W!.C = '85432';
    stubModelSequence([JSON.stringify({ boards: [{ boardNo: 1, hands, confidence: 'low' }] })]);
    const result = await parseScreenshot({ image: 'data:image/png;base64,AAAA', apiKey: 'test-key' });
    const board = result.boards[0]!;
    expect(board.pbn).toBeNull();
    expect(board.issues.some((i) => i.includes('应为 13 张'))).toBe(true);
    expect(board.issues.some((i) => i.includes('重复'))).toBe(true);
  });

  it('牌张校验未通过时把问题反馈给模型二次核对并采用修正结果', async () => {
    const badHands = fullDeal();
    // 模拟把别家的牌错抄到 W：造成重复与张数异常
    badHands.W!.S = 'AK' + badHands.W!.S;
    const bad = { boards: [{ boardNo: 1, hands: badHands, confidence: 'high' }] };
    const good = { boards: [{ boardNo: 1, hands: fullDeal(), confidence: 'high' }] };
    stubModelSequence([JSON.stringify(bad), JSON.stringify(good)]);
    const result = await parseScreenshot({ image: 'data:image/png;base64,AAAA', apiKey: 'test-key' });
    expect(calls).toHaveLength(2);
    const repairText = String(
      (calls[1]!.body?.messages as { content: { text?: string }[] }[])[1]!.content[0]!.text ?? '',
    );
    expect(repairText).toContain('校验发现以下问题');
    expect(repairText).toContain('重复');
    expect(result.boards[0]!.pbn).not.toBeNull();
    expect(result.boards[0]!.issues.some((i) => i.includes('重复') || i.includes('张'))).toBe(false);
  });

  it('二次核对返回无效内容时保留第一轮结果与问题列表', async () => {
    const badHands = fullDeal();
    badHands.W!.S = 'AK' + badHands.W!.S;
    const bad = { boards: [{ boardNo: 1, hands: badHands, confidence: 'high' }] };
    stubModelSequence([JSON.stringify(bad), '抱歉，我无法识别这张图片。']);
    const result = await parseScreenshot({ image: 'data:image/png;base64,AAAA', apiKey: 'test-key' });
    expect(calls).toHaveLength(2);
    expect(result.boards[0]!.pbn).toBeNull();
    expect(result.boards[0]!.issues.some((i) => i.includes('重复'))).toBe(true);
  });

  it('模型返回非 JSON 时抛出可读错误', async () => {
    stubModelSequence(['抱歉，我无法识别这张图片。']);
    await expect(parseScreenshot({ image: 'data:image/png;base64,AAAA', apiKey: 'test-key' })).rejects.toMatchObject({
      code: 'BAD_MODEL_OUTPUT',
    });
  });

  it('模型接口返回 HTTP 400 时给出可读错误信息', async () => {
    stubModelSequence(['__HTTP_400__']);
    await expect(parseScreenshot({ image: 'data:image/png;base64,AAAA', apiKey: 'test-key' })).rejects.toMatchObject({
      code: 'MODEL_ERROR',
      message: '模型接口返回 HTTP 400：max_tokens参数非法：限制数值范围[1,1024]',
    });
  });
});
