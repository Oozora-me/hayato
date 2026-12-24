import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePbn } from '@/lib/core/pbn';
import { serializeBoard, serializePbn } from '@/lib/core/serialize';
import { contractLabelOf, defaultPlayStart, resolveContract, resolveResult, resolveScore, tricksFromPlay, getTag, withTag } from '@/lib/core/board';

const DEAL = 'N:QJ853.A4.93.AQJ8 9.Q8532.72.T9763 KT72.JT96.AKJ86.- A64.K7.QT54.K542';

const SIMPLE_BOARD = `[Event "Test Club Game"]
[Site "Shanghai"]
[Date "2026.05.01"]
[Board "1"]
[West "W Player"]
[North "N Player"]
[East "E Player"]
[South "S Player"]
[Dealer "N"]
[Vulnerable "None"]
[Deal "${DEAL}"]
[Scoring "MP"]
[Declarer "N"]
[Contract "4S"]
[Result "10"]
[Auction "N"]
1S Pass 2C Pass
2S Pass 4S Pass
Pass Pass
[Play "E"]
D7 DJ DQ D3
D2 D6 D5 D9
S9 SK SA S3
H2 H6 H7 HA
H3 S2 S6 S5
*`;

describe('pbn: 基础解析', () => {
  it('解析单副牌全部标签、叫牌与出牌', () => {
    const { boards, diagnostics } = parsePbn(SIMPLE_BOARD);
    expect(diagnostics).toEqual([]);
    expect(boards.length).toBe(1);
    const b = boards[0]!;
    expect(b.tags.Event).toBe('Test Club Game');
    expect(b.tags.Contract).toBe('4S');
    expect(b.hasDeal).toBe(true);
    expect(b.auctionStart).toBe('N');
    expect(b.auction.map((c) => c.call)).toEqual(['1S', 'Pass', '2C', 'Pass', '2S', 'Pass', '4S', 'Pass', 'Pass', 'Pass']);
    expect(b.playStart).toBe('E');
    expect(b.play.length).toBe(20);
    expect(b.play[19]).toEqual({ card: 'S5' });
    expect(b.notes).toEqual({});
  });

  it('解析多副牌文件：缺少 Event 时以 Board 标签切分', () => {
    const text = `[Board "1"]
[Deal "${DEAL}"]
[Contract "4S"]
[Result "10"]

[Board "2"]
[Deal "${DEAL}"]
[Contract "3NT"]
[Result "9"]`;
    const { boards } = parsePbn(text);
    expect(boards.length).toBe(2);
    expect(boards[0]!.tags.Board).toBe('1');
    expect(boards[0]!.tags.Dealer).toBe('N');
    expect(boards[0]!.tags.Vulnerable).toBe('None');
    expect(boards[1]!.tags.Dealer).toBe('E');
    expect(boards[1]!.tags.Vulnerable).toBe('NS');
    expect(contractLabelOf(boards[1]!)).toBe('3NT');
  });

  it('缺失 Dealer / Vulnerable 时按牌号推导', () => {
    const text = `[Event "E"]
[Board "4"]
[Deal "${DEAL}"]

[Event "E"]
[Board "9"]
[Deal "${DEAL}"]`;
    const { boards, diagnostics } = parsePbn(text);
    expect(boards.length).toBe(2);
    expect(boards[0]!.tags.Dealer).toBe('W');
    expect(boards[0]!.tags.Vulnerable).toBe('All');
    expect(boards[1]!.tags.Dealer).toBe('N');
    expect(boards[1]!.tags.Vulnerable).toBe('EW');
    expect(diagnostics.some((d) => d.message.includes('缺少 Dealer'))).toBe(true);
  });

  it('支持 1/2/3/4 方位与 E 起手 Deal', () => {
    const text = `[Event "X"]
[Board "2"]
[Dealer "2"]
[Vulnerable "N-S"]
[Deal "E:9.Q8532.72.T9763 KT72.JT96.AKJ86.- A64.K7.QT54.K542 QJ853.A4.93.AQJ8"]
[Contract "3NT"]
`;
    const { boards, diagnostics } = parsePbn(text);
    expect(diagnostics.filter((d) => d.level === 'error')).toEqual([]);
    const b = boards[0]!;
    expect(b.tags.Dealer).toBe('E');
    expect(b.tags.Vulnerable).toBe('NS');
    expect(b.hasDeal).toBe(true);
    expect(b.deal.E.S).toEqual(['9']);
    expect(b.deal.N.C).toEqual(['A', 'Q', 'J', '8']);
  });

  it('注释、后缀、NAG 与违规标记', () => {
    const text = `[Event "Notes"]
[Board "3"]
[Dealer "S"]
[Vulnerable "EW"]
[Deal "${DEAL}"]
[Auction "S"]
1C =1= Pass 1H! 2S?
[Note "1=精确体系 16+ 点"]
[Play "W"]
SA! S5 S3 =2= HK
[Note "2=欢迎信号"]
*`;
    const { boards, diagnostics } = parsePbn(text);
    expect(diagnostics).toEqual([]);
    const b = boards[0]!;
    expect(b.auction).toEqual([
      { call: '1C', note: '精确体系 16+ 点' },
      { call: 'Pass' },
      { call: '1H', suffix: '!' },
      { call: '2S', suffix: '?' },
    ]);
    expect(b.play[0]).toEqual({ card: 'SA', suffix: '!' });
    expect(b.play[2]).toEqual({ card: 'S3', note: '欢迎信号' });
    expect(b.play[3]).toEqual({ card: 'HK' });
  });

  it('不完整/占位出牌与 - 牌型', () => {
    const text = `[Event "Partial"]
[Board "5"]
[Deal "N:QJ853.A4.93.AQJ8 - .Q8532.72.T9763 KT72.JT96.AKJ86.A64 K7.QT54.K542.-"]
[Play "E"]
D7 - DQ D3
*`;
    const { boards, diagnostics } = parsePbn(text);
    expect(boards[0]!.play.length).toBe(4);
    expect(boards[0]!.play[1]!.card).toBeNull();
    expect(diagnostics.filter((d) => d.level === 'error').length).toBeGreaterThan(0);
  });

  it('Auction/Play 之后的辅助标签不会切分牌局', () => {
    const text = `[Event "A"]
[Board "1"]
[Deal "${DEAL}"]
[Auction "N"]
Pass Pass Pass Pass
[Play "E"]
SA S5 S3 S2
*
[Score "NS 0"]
[Competition "Teams"]
[Application "LoveBridge"]
[OptimumScore ""]

[Event "A"]
[Board "2"]
[Deal "${DEAL}"]
[Auction "N"]
1S Pass Pass Pass
[Score "NS 100"]
[Competition "Teams"]`;
    const { boards } = parsePbn(text);
    expect(boards.length).toBe(2);
    expect(boards[0]!.tags.Competition).toBe('Teams');
    expect(boards[0]!.tags.Application).toBe('LoveBridge');
    expect(boards[1]!.tags.Score).toBe('NS 100');
  });

  it('标签里的转义引号与反斜杠', () => {
    const text = `[Event "Caf\\"e \\\\ Night"]
[Board "1"]
[Deal "${DEAL}"]`;
    const { boards } = parsePbn(text);
    expect(boards[0]!.tags.Event).toBe('Caf"e \\ Night');
  });

  it('无效 Deal 给出错误诊断但仍保留牌局', () => {
    const text = `[Event "Bad"]
[Board "1"]
[Deal "N:AKQ.J.T.9 AKQ.J.T.9 AKQ.J.T.9 AKQ.J.T.9"]
[Auction "N"]
1S X XX Pass`;
    const { boards, diagnostics } = parsePbn(text);
    expect(boards.length).toBe(1);
    expect(boards[0]!.hasDeal).toBe(false);
    expect(diagnostics.some((d) => d.level === 'error')).toBe(true);
  });

  it('非法叫牌 token 报错并跳过', () => {
    const { boards, diagnostics } = parsePbn(`[Event "X"]\n[Board "1"]\n[Auction "N"]\n1S Pass Foo 2S`);
    expect(boards[0]!.auction.map((c) => c.call)).toEqual(['1S', 'Pass', '2S']);
    expect(diagnostics.some((d) => d.message.includes('Foo'))).toBe(true);
  });
});

describe('pbn: 序列化与往返', () => {
  it('序列化后重新解析保持一致', () => {
    const first = parsePbn(SIMPLE_BOARD).boards[0]!;
    const text = serializeBoard(first);
    const second = parsePbn(text).boards[0]!;
    expect(second.tags).toEqual(first.tags);
    expect(second.auction).toEqual(first.auction);
    expect(second.play).toEqual(first.play);
    expect(second.deal).toEqual(first.deal);
    expect(serializeBoard(second)).toBe(text);
  });

  it('注释、后缀序列化后再解析', () => {
    const text = `[Event "Notes"]
[Board "3"]
[Dealer "S"]
[Vulnerable "EW"]
[Deal "${DEAL}"]
[Auction "S"]
1C =1= Pass 1H! 2S?
[Note "1=精确体系 16+ 点"]
[Play "W"]
SA! S5 S3 =2= HK
[Note "2=欢迎信号"]
*`;
    const b1 = parsePbn(text).boards[0]!;
    const out = serializeBoard(b1);
    expect(out).toContain('[Note "1=精确体系 16+ 点"]');
    expect(out).toContain('[Note "2=欢迎信号"]');
    const b2 = parsePbn(out).boards[0]!;
    expect(b2.auction).toEqual(b1.auction);
    expect(b2.play).toEqual(b1.play);
  });

  it('多副牌序列化以空行分隔', () => {
    const boards = parsePbn(SIMPLE_BOARD + '\n\n' + SIMPLE_BOARD.replace('"1"', '"2"')).boards;
    const text = serializePbn(boards);
    const again = parsePbn(text);
    expect(again.boards.length).toBe(2);
    expect(again.diagnostics).toEqual([]);
  });
});

describe('board: 定约、结果与分数推导', () => {
  it('标签优先；缺少标签时由叫牌推导', () => {
    const text = `[Event "X"]
[Board "1"]
[Deal "${DEAL}"]
[Auction "N"]
1S Pass 4S Pass
Pass Pass`;
    const b = parsePbn(text).boards[0]!;
    const resolved = resolveContract(b);
    expect(resolved.source).toBe('auction');
    expect(resolved.contract).toMatchObject({ level: 4, denom: 'S', doubled: 0 });
    expect(resolved.declarer).toBe('N');
    expect(contractLabelOf(b)).toBe('4♠');
  });

  it('Passed out 判定', () => {
    const b = parsePbn(`[Board "1"]\n[Deal "${DEAL}"]\n[Auction "N"]\nPass Pass Pass Pass`).boards[0]!;
    expect(resolveContract(b).passedOut).toBe(true);
    expect(contractLabelOf(b)).toBe('Pass');
  });

  it('由标签计算分数；修改标签后分数更新', () => {
    const b = parsePbn(SIMPLE_BOARD).boards[0]!;
    const score = resolveScore(b);
    expect(score?.nsScore).toBe(420);
    expect(score?.made).toBe(true);
    const changed = withTag(b, 'Result', '9');
    expect(resolveScore(changed)?.nsScore).toBe(-50);
    expect(resolveResult(changed).tricks).toBe(9);
  });

  it('完整出牌时可统计各墩赢家与庄家方墩数', () => {
    const b = parsePbn(SIMPLE_BOARD).boards[0]!;
    const r = tricksFromPlay(b);
    // 5 墩完整出牌（4♠ 定约，黑桃为将牌）：
    // 固定方位列（E/S/W/N），每墩由上一墩赢家领出：
    // 第 1 墩 E 首攻 D7，W 的 DQ 赢；第 2 墩 W 领出，N 的 D9 赢；第 3 墩 N 领出，W 的 SA 赢；
    // 第 4 墩 W 领出，N 的 HA 赢；第 5 墩 N 领出，W 的 S6 赢。庄家方（NS）拿到第 2、4 墩。
    expect(r.completedTricks).toBe(5);
    expect(r.declarerSideTricks).toBe(2);
    expect(getTag(b, 'Contract')).toBe('4S');
  });

  it('出牌不完整时不会误判结果', () => {
    const text = `[Event "X"]
[Board "1"]
[Deal "${DEAL}"]
[Auction "N"]
1S Pass 4S Pass
Pass Pass
[Play "E"]
S9 SA`;
    const b = parsePbn(text).boards[0]!;
    expect(resolveResult(b)).toEqual({ tricks: null, source: 'none' });
  });
});

describe('首攻方位：无 Play / Declarer 标签时由叫牌推导', () => {
  // N 开叫梅花，最终 4♣ 由 W 叫出，但东西方最先叫梅花的是 E → 庄家 E，首攻应为 E 左手 S
  const AUCTION_ONLY = `[Board "1"]
[Dealer "N"]
[Vulnerable "None"]
[Deal "${DEAL}"]
[Auction "N"]
1C 2C 3C 4C
Pass Pass Pass`;

  it('由最终定约推导庄家 E，首攻取庄家左手 S', () => {
    const { boards, diagnostics } = parsePbn(AUCTION_ONLY);
    expect(diagnostics).toEqual([]);
    const b = boards[0]!;
    expect(b.auction.map((c) => c.call)).toEqual(['1C', '2C', '3C', '4C', 'Pass', 'Pass', 'Pass']);
    const resolved = resolveContract(b);
    expect(resolved.source).toBe('auction');
    expect(resolved.declarer).toBe('E');
    expect(b.playStart).toBe('S');
    expect(defaultPlayStart(b)).toBe('S');
  });

  it('保存演示（序列化 → 重新解析）后首攻方位不丢失', () => {
    const first = parsePbn(AUCTION_ONLY).boards[0]!;
    expect(first.playStart).toBe('S');
    const saved = parsePbn(serializeBoard(first)).boards[0]!;
    expect(resolveContract(saved).declarer).toBe('E');
    expect(saved.playStart).toBe('S');
  });

  it('有 Declarer 标签但无 Play 标签时优先按 Declarer 推导', () => {
    const text = `[Board "2"]
[Dealer "N"]
[Vulnerable "None"]
[Deal "${DEAL}"]
[Declarer "W"]
[Auction "N"]
Pass 1S Pass 4S
Pass Pass Pass`;
    const b = parsePbn(text).boards[0]!;
    expect(b.playStart).toBe('N');
  });

  it('显式 Play 标签优先于叫牌推导', () => {
    const text = `${AUCTION_ONLY}
[Play "W"]
S2 SK SA S3
*`;
    const b = parsePbn(text).boards[0]!;
    expect(b.playStart).toBe('W');
  });
});

describe('pbn: 2026 USBC 真实牌谱回归', () => {
  const seedFile = path.join(process.cwd(), 'seed', 'pbn', 'usbc-2026-open', 'rr-01.pbn');
  const exists = fs.existsSync(seedFile);
  it.skipIf(!exists)('解析 rr-01.pbn：176 条记录、无诊断、全部有牌型与叫牌', () => {
    const text = fs.readFileSync(seedFile, 'utf8');
    const { boards, diagnostics } = parsePbn(text);
    expect(diagnostics).toEqual([]);
    expect(boards.length).toBeGreaterThan(150);
    expect(boards.every((b) => b.hasDeal)).toBe(true);
    expect(boards.every((b) => b.auction.length > 0)).toBe(true);
    expect(boards.some((b) => b.play.length > 0)).toBe(true);
    // 首副牌（Open Room, Table 1）
    const first = boards[0]!;
    expect(first.tags.Room).toBe('Open');
    expect(first.tags.Board).toBe('1');
    expect(first.auction.length).toBe(14);
    expect(first.play.length).toBe(16);
    // 往返序列化后记录数保持
    const roundTrip = parsePbn(serializePbn(boards.slice(0, 8)));
    expect(roundTrip.boards.length).toBe(8);
    expect(roundTrip.diagnostics).toEqual([]);
  });
});
