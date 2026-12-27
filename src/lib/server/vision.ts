import http from 'node:http';
import https from 'node:https';
import { z } from 'zod';
import {
  auctionEndIndex,
  dealerForBoardNo,
  deriveContract,
  formatContractTag,
  isAuctionLegal,
  normalizeVulnerability,
  parseCallToken,
  parseContractTag,
  vulnerabilityForBoardNo,
} from '@/lib/core/auction';
import { parsePbn } from '@/lib/core/pbn';
import { serializeBoard } from '@/lib/core/serialize';
import { cropAuctionTable, cropEdgeHands } from './vision-hands';
import type { Seat, Suit, Vulnerability } from '@/lib/core/types';

export interface VisionBoard {
  boardNo: number;
  pbn: string | null;
  dealer: Seat;
  dealerAssumed: boolean;
  vulnerable: Vulnerability;
  vulAssumed: boolean;
  contract: string | null;
  declarer: Seat | null;
  result: number | null;
  auctionIncluded: boolean;
  cardsDetected: boolean;
  confidence: string;
  notes: string;
  issues: string[];
}

export interface VisionParseResult {
  boards: VisionBoard[];
  model: string;
  ms: number;
}

export class VisionError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const RANK_ORDER = 'AKQJT98765432';

function normalizeRanks(raw: unknown): string {
  let text = '';
  if (typeof raw === 'string') text = raw;
  else if (Array.isArray(raw)) text = raw.map((v) => String(v)).join(' ');
  if (!text) return '';
  const cleaned = text.toUpperCase().replace(/10/g, 'T').replace(/[^AKQJT98765432]/g, '');
  const set = new Set(cleaned.split(''));
  return [...RANK_ORDER].filter((r) => set.has(r)).join('');
}

function normalizeSeat(raw: unknown): Seat | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toUpperCase().replace(/家/g, '');
  const map: Record<string, Seat> = {
    N: 'N', NORTH: 'N', 北: 'N',
    E: 'E', EAST: 'E', 东: 'E', 東: 'E',
    S: 'S', SOUTH: 'S', 南: 'S',
    W: 'W', WEST: 'W', 西: 'W',
  };
  return map[key] ?? null;
}

function normalizeVul(raw: unknown): Vulnerability | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  if (/^(both|all|双有|双方|双方有局|均有局)$/i.test(text)) return 'All';
  if (/^(none|love|nil|无局|双无|双方无局)$/i.test(text)) return 'None';
  if (/^(ns|n\/s|n-s|南北|南北有局)$/i.test(text)) return 'NS';
  if (/^(ew|e\/w|e-w|东西|东西有局)$/i.test(text)) return 'EW';
  return normalizeVulnerability(text);
}

function normalizeContract(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let text = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!text) return null;
  if (/^(PASS|P|AP|—|-|\/)$/.test(text)) return 'Pass';
  text = text.replace(/♠/g, 'S').replace(/♥/g, 'H').replace(/♦/g, 'D').replace(/♣/g, 'C');
  const parsed = parseContractTag(text);
  return parsed ? formatContractTag(parsed) : null;
}

function normalizeResult(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.round(raw);
    return n >= 0 && n <= 13 ? n : null;
  }
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (/^(down|宕|-\d)/i.test(text) || /宕/.test(text)) return null;
    const m = /^=?(\d{1,2})\s*(？|墩|tricks?)?$/i.exec(text);
    if (m) {
      const n = Number(m[1]);
      return n >= 0 && n <= 13 ? n : null;
    }
  }
  return null;
}

const handSchema = z.record(z.string(), z.unknown()).nullable().optional();
const boardSchema = z.object({
  boardNo: z.union([z.number(), z.string(), z.null()]).optional(),
  dealer: z.unknown().optional(),
  vul: z.unknown().optional(),
  vulnerable: z.unknown().optional(),
  contract: z.unknown().optional(),
  declarer: z.unknown().optional(),
  result: z.unknown().optional(),
  hands: z.record(z.string(), z.unknown()).nullable().optional(),
  auction: z.array(z.unknown()).nullable().optional(),
  confidence: z.unknown().optional(),
  notes: z.unknown().optional(),
});
const modelSchema = z.union([
  z.object({ boards: z.array(boardSchema).min(1).max(8) }),
  z
    .array(boardSchema)
    .min(1)
    .max(8)
    .transform((boards) => ({ boards })),
]);

const SUIT_KEYS: Record<string, Suit> = {
  S: 'S', SPADES: 'S', SPADE: 'S', 黑桃: 'S', '♠': 'S',
  H: 'H', HEARTS: 'H', HEART: 'H', 红心: 'H', 紅心: 'H', 红桃: 'H', 紅桃: 'H', '♥': 'H', '♡': 'H',
  D: 'D', DIAMONDS: 'D', DIAMOND: 'D', 方块: 'D', 方塊: 'D', 方片: 'D', '♦': 'D', '♢': 'D',
  C: 'C', CLUBS: 'C', CLUB: 'C', 梅花: 'C', '♣': 'C', '♧': 'C',
};

const EMPTY_HAND: Record<Suit, string> = { S: '', H: '', D: '', C: '' };

const SUIT_LABEL_RE =
  /(?:^|[;；,，\s/|])(S|H|D|C|SPADES|HEARTS|DIAMONDS|CLUBS|♠|♥|♦|♣|黑桃|红桃|红心|方块|方片|梅花)\s*[:：=]?\s*([AKQJT98765432]+)/gi;

/** 解析整手牌文字：PBN 点分（AT5.A.A54.AKQT94）或带花色标签（S:AT5;H:A;D:A54;C:AKQT94 / ♠AT5 ♥A ...） */
function parseHandString(raw: string): Record<Suit, string> | null {
  const text = raw.trim();
  if (!text) return null;
  const out: Record<Suit, string> = { ...EMPTY_HAND };
  if (text.includes('.')) {
    const parts = text.split('.').map((part) => part.trim());
    if (parts.length === 4) {
      (['S', 'H', 'D', 'C'] as Suit[]).forEach((suit, index) => {
        out[suit] = normalizeRanks(parts[index]);
      });
      if (out.S || out.H || out.D || out.C) return out;
    }
  }
  let matched = false;
  SUIT_LABEL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SUIT_LABEL_RE.exec(text)) !== null) {
    const suit = SUIT_KEYS[m[1]!.toUpperCase()];
    if (suit) {
      const ranks = normalizeRanks(m[2]);
      if (ranks) {
        out[suit] = ranks;
        matched = true;
      }
    }
    if (SUIT_LABEL_RE.lastIndex === m.index) SUIT_LABEL_RE.lastIndex += 1;
  }
  return matched ? out : null;
}

function readHand(raw: unknown): Record<Suit, string> {
  const out: Record<Suit, string> = { ...EMPTY_HAND };
  if (typeof raw === 'string') return parseHandString(raw) ?? out;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const suit = SUIT_KEYS[key.trim().toUpperCase()];
    if (!suit) continue;
    const ranks = normalizeRanks(value);
    if (ranks) out[suit] = ranks;
  }
  return out;
}

function readHands(raw: unknown): Record<Seat, Record<Suit, string>> {
  const out: Record<Seat, Record<Suit, string>> = {
    N: { ...EMPTY_HAND }, E: { ...EMPTY_HAND }, S: { ...EMPTY_HAND }, W: { ...EMPTY_HAND },
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const seat = normalizeSeat(key);
    if (!seat) continue;
    out[seat] = readHand(value);
  }
  return out;
}

function normalizeAuction(raw: unknown): { tokens: string[]; invalid: string[] } {
  const tokens: string[] = [];
  const invalid: string[] = [];
  const push = (item: unknown) => {
    if (Array.isArray(item)) {
      for (const sub of item) push(sub);
      return;
    }
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      push(rec.call ?? rec.bid ?? rec.value ?? '');
      return;
    }
    const text = typeof item === 'string' ? item.trim() : '';
    if (!text) return;
    // 叫牌表中的空格常写作 — / – / - / −；结束标记为 = / AP / //
    if (/^[—–\-−]+$/.test(text)) {
      tokens.push('Pass');
      return;
    }
    if (/^(=|AP|\/\/)$/i.test(text)) {
      if (tokens[tokens.length - 1] !== 'AP') tokens.push('AP');
      return;
    }
    const parsed = parseCallToken(text);
    if (!parsed) {
      invalid.push(text);
      return;
    }
    if (tokens[tokens.length - 1] === 'AP') return; // 叫牌结束后的内容忽略
    tokens.push(parsed.call);
  };
  if (Array.isArray(raw)) {
    for (const item of raw) push(item);
  }
  return { tokens, invalid };
}

/**
 * 小模型偶尔把 X 同时并进前面的定约格（输出 "4HX"）又在后面再单列一个 "X"，
 * 导致叫牌非法或出现重复加倍。这里仅在此类修复能得到合法且完整结束的叫牌序列时采用。
 */
function repairDoubledDouble(tokens: string[], dealer: Seat): string[] | null {
  if (!tokens.includes('X')) return null;
  for (let i = 0; i < tokens.length; i += 1) {
    const match = /^([1-7](?:S|H|D|C|NT))X$/.exec(tokens[i]!);
    if (!match) continue;
    if (!tokens.slice(i + 1).includes('X')) continue;
    const fixed = [...tokens.slice(0, i), match[1]!, ...tokens.slice(i + 1)];
    const calls = fixed.map((call) => ({ call }));
    if (isAuctionLegal(calls, dealer) && auctionEndIndex(calls) >= calls.length) return fixed;
  }
  return null;
}

function handText(hand: Record<Suit, string>): string {
  return [hand.S, hand.H, hand.D, hand.C].map((ranks) => ranks || '-').join('.');
}

function buildBoard(raw: z.infer<typeof boardSchema>, index: number): VisionBoard {
  const issues: string[] = [];

  const boardNoRaw = typeof raw.boardNo === 'string' ? raw.boardNo : raw.boardNo;
  let boardNoFromModel: number | null = null;
  if (typeof boardNoRaw === 'number' && Number.isFinite(boardNoRaw)) {
    boardNoFromModel = boardNoRaw > 0 && boardNoRaw <= 999 ? Math.round(boardNoRaw) : null;
  } else if (typeof boardNoRaw === 'string') {
    // 兼容 "BD 7" / "Board 7" / "第 7 副" 等写法
    const m = /(\d{1,3})/.exec(boardNoRaw);
    if (m) {
      const n = Number(m[1]);
      if (n > 0 && n <= 999) boardNoFromModel = n;
    }
  }
  const boardNo = boardNoFromModel ?? index + 1;

  const detectedDealer = normalizeSeat(raw.dealer);
  const dealer = detectedDealer ?? dealerForBoardNo(boardNo);
  const dealerAssumed = !detectedDealer;
  if (dealerAssumed) issues.push(`未识别到发牌方，已按第 ${boardNo} 副默认 ${dealer} 家发牌`);

  const detectedVul = normalizeVul(raw.vul ?? raw.vulnerable);
  const vulnerable = detectedVul ?? vulnerabilityForBoardNo(boardNo);
  const vulAssumed = !detectedVul;
  if (vulAssumed) issues.push(`未识别到局况，已按第 ${boardNo} 副默认「${vulnerable === 'None' ? '无局' : vulnerable === 'All' ? '双有' : vulnerable === 'NS' ? '南北有局' : '东西有局'}」`);

  let contract = normalizeContract(raw.contract);
  let declarer = normalizeSeat(raw.declarer);
  if (!contract && declarer) declarer = null;

  const hands = readHands(raw.hands);
  const cardsDetected = Object.values(hands).some((h) => h.S || h.H || h.D || h.C);
  let dealOk = cardsDetected;
  if (cardsDetected) {
    const seen = new Map<string, Seat>();
    for (const seat of ['N', 'E', 'S', 'W'] as Seat[]) {
      const hand = hands[seat];
      const count = hand.S.length + hand.H.length + hand.D.length + hand.C.length;
      if (count !== 13) {
        issues.push(`${seat} 家识别到 ${count} 张牌（应为 13 张）`);
        dealOk = false;
      }
      for (const suit of ['S', 'H', 'D', 'C'] as Suit[]) {
        for (const rank of hand[suit]) {
          const card = `${suit}${rank}`;
          const prev = seen.get(card);
          if (prev) {
            issues.push(`牌 ${rank}${suit === 'S' ? '♠' : suit === 'H' ? '♥' : suit === 'D' ? '♦' : '♣'} 重复出现在 ${prev} 与 ${seat}`);
            dealOk = false;
          } else {
            seen.set(card, seat);
          }
        }
      }
    }
    if (seen.size !== 52) {
      issues.push(`共识别到 ${seen.size} 张不重复的牌（应为 52 张）`);
      dealOk = false;
    }
  } else {
    issues.push('未识别到四家手牌');
  }

  let { tokens: auctionTokens, invalid: invalidCalls } = normalizeAuction(raw.auction);
  let auctionIncluded = false;
  if (invalidCalls.length > 0) {
    issues.push(`叫牌记录含有无法识别的叫品（${invalidCalls.slice(0, 4).join('、')}），已忽略整段叫牌记录`);
  } else if (auctionTokens.length >= 4) {
    auctionIncluded = true;
  } else if (auctionTokens.length > 0) {
    issues.push('叫牌记录不完整（少于 4 个叫品），已忽略');
  }

  // 只识别到叫牌过程时，按叫牌自动推导最终定约与庄家（如 1S 2D X — ... 5D X — = → 5DX 庄家 N）
  if (auctionIncluded) {
    let auctionCalls = auctionTokens.map((call) => ({ call }));
    if (!isAuctionLegal(auctionCalls, dealer) || auctionEndIndex(auctionCalls) < auctionCalls.length) {
      const fixedTokens = repairDoubledDouble(auctionTokens, dealer);
      if (fixedTokens) {
        auctionTokens = fixedTokens;
        auctionCalls = fixedTokens.map((call) => ({ call }));
      }
    }
    if (!isAuctionLegal(auctionCalls, dealer)) {
      issues.push('叫牌过程不符合叫牌规则（或叫牌结束后仍有叫品），请核对右上角叫牌表并修正');
    } else if (auctionEndIndex(auctionCalls) < auctionCalls.length) {
      issues.push('叫牌已结束后仍有叫品，请核对右上角叫牌表的结束标记');
    }
    if (!contract || !declarer) {
      const derived = deriveContract(auctionCalls, dealer);
      if (derived) {
        const derivedText = formatContractTag({ level: derived.level, denom: derived.denom, doubled: derived.doubled });
        if (!contract) contract = derivedText;
        if (!declarer && parseContractTag(contract)?.denom === derived.denom) declarer = derived.declarer;
      }
    }
  }
  if (contract && !declarer) {
    issues.push(`识别到定约 ${contract}，但未识别到庄家，导入后请在编辑器中指定`);
  }

  let result = normalizeResult(raw.result);
  if (result !== null && !contract) {
    issues.push(`识别到结果 ${result} 墩，但没有定约，已忽略结果`);
    result = null;
  }

  let pbn: string | null = null;
  if (dealOk) {
    const lines: string[] = [];
    lines.push('[Event "截图识别牌局"]');
    lines.push(`[Board "${boardNo}"]`);
    lines.push(`[Dealer "${dealer}"]`);
    lines.push(`[Vulnerable "${vulnerable}"]`);
    lines.push(`[Deal "N:${handText(hands.N)} ${handText(hands.E)} ${handText(hands.S)} ${handText(hands.W)}"]`);
    if (contract === 'Pass') {
      lines.push('[Contract "Pass"]');
    } else if (contract) {
      lines.push(`[Contract "${contract}"]`);
      if (declarer) lines.push(`[Declarer "${declarer}"]`);
    }
    if (result !== null) lines.push(`[Result "${result}"]`);
    if (auctionIncluded) {
      lines.push(`[Auction "${dealer}"]`);
      for (let i = 0; i < auctionTokens.length; i += 4) {
        lines.push(auctionTokens.slice(i, i + 4).join(' '));
      }
    }
    const text = lines.join('\n');
    try {
      const parsed = parsePbn(text);
      const board = parsed.boards[0];
      const errors = parsed.diagnostics.filter((d) => d.level === 'error');
      if (!board || errors.length > 0) {
        issues.push(...errors.slice(0, 3).map((e) => `生成的牌局校验未通过：${e.message}`));
      } else {
        pbn = serializeBoard(board);
      }
    } catch (error) {
      issues.push(`生成的牌局校验未通过：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!pbn && issues.length === 0) issues.push('生成的牌局校验未通过');
  }

  const confidenceRaw = typeof raw.confidence === 'string' ? raw.confidence.trim().toLowerCase() : '';
  const confidence = ['high', 'medium', 'low'].includes(confidenceRaw) ? confidenceRaw : 'medium';
  const notes = typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 600) : '';

  return {
    boardNo,
    pbn,
    dealer,
    dealerAssumed,
    vulnerable,
    vulAssumed,
    contract,
    declarer,
    result,
    auctionIncluded,
    cardsDetected,
    confidence,
    notes,
    issues,
  };
}

const SYSTEM_PROMPT = `你是桥牌牌局截图识别器，只输出 JSON，不要输出解释或 markdown 代码块。先看清牌桌四周的发牌方、局况、叫牌表，再逐家抄牌（只有图上用文字列出牌张时才抄，画成扑克牌图案的不要猜）。`;

const USER_PROMPT = `识别图片中的桥牌牌局（可能是多副），只输出一个 JSON：
{"boards":[{"boardNo":null,"dealer":null,"vul":null,"contract":null,"declarer":null,"result":null,"hands":{"N":"","E":"","S":"","W":""},"auction":[],"confidence":"high","notes":""}]}

识别规则：
1. hands（手牌）：hands 是四个座位到字符串的映射，如 "hands":{"N":"S:AT5;H:A;D:A54;C:AKQT94","E":"...","S":"...","W":"..."}（每家一个字符串，格式 "S:黑桃;H:红心;D:方块;C:梅花"，10 写作 T；也可以直接写 PBN 点分格式 "AT5.A.A54.AKQT94"）。只有当图上用文字列出牌张时才填：a) 四行文字布局，每家框内从上到下是 ♠黑桃S、♥红心H、♦方块D、♣梅花C 四行；b) 图上印着 "N:♠AKQ…" 或 PBN 之类的文字牌型，按文字抄。若手牌区画的是扑克牌图案（一叠小牌，看不清或排成图形），hands 四家全部填空字符串 ""（不要编造任何牌张），系统另有专门流程识别扑克牌图案。四行文字布局每行从左到右是点数（A K Q J 10 9…），注意不要把花色符号读成点数。
2. boardNo：抄牌号数字（如 BD 7 / Board 7 / 第 7 副）；图上没有可填 null。
3. dealer（发牌方）：必须仔细识别。优先看图上的文字标注（如 "Dealer:W"、"Dealer W"、"发牌：西"）、牌号旁的 D 标记、座位高亮；如果有叫牌表，第一行最靠上的第一个有叫品的列就是 dealer（开叫方）。只要能判断就必须填 N/E/S/W。
4. vul（局况）：图上写了就填：双有/双方有局/Both=Both，双无/无局/None=None，南北/N-S Vul/NS=NS，东西/E-W Vul/EW=EW；注意 "NS:简易二盖一"、"EW:CCBA" 这类是约定叫体系不是局况，不能据此判断局况。图上没写可填 null，系统会按 boardNo 标准循环推断。
5. auction（叫牌过程，重点）：牌桌旁常有一张叫牌表，表头给出四列座位顺序（可能是 S W N E，也可能是别的顺序）。读法：每一行从左到右、按表头列顺序读，行从上到下读；第一行里 dealer 左边的列是空格/没有叫品（叫牌从 dealer 开始），跳过这些空格。例如：表头 S W N E、dealer=W，图上第一行 S 列为空、W=2♥、N=3NT、E=4♥；第二行 S=PASS、W=PASS、N=X、E=PASS；第三行 S=PASS、W=PASS —— 则 auction=["2H","3NT","4H","Pass","Pass","X","Pass","Pass","Pass"]（X 紧跟在 W 的 PASS 之后、4H 之后，不能把 X 挪到 3NT 后面）。
   - 定约：1♠→"1S"、2♦→"2D"、3NT→"3NT"、4♥X→"4HX"，花色用字母 S/H/D/C，无将用 NT（保留阶数数字）。
   - 横线 — / – / - 及绿色的 PASS 都表示 Pass，输出 "Pass"。
   - X 输出 "X"，XX 输出 "XX"。
   - = / AP / // 表示叫牌结束，输出 "AP" 放在 auction 末尾。
   - 输出必须符合顺时针轮转顺序（每个叫品后轮到下一家）；图上没有叫牌表或表为空时 auction 输出 []。
6. contract/declarer/result：图上有明确标注就填（contract 如 4S/3NT/4HX；result 是庄家墩数 0-13）；若只有叫牌表，contract/declarer 填 null，系统会根据 auction 推导。
7. 看不清或没有出现的字段才填 null，不要编造牌张或叫品。只输出 JSON，不要 markdown 或解释。`;

interface ChatCompletionResponse {
  choices?: { message?: { content?: unknown } }[];
  error?: { message?: string };
}

function extractText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part) return String((part as { text?: unknown }).text ?? '');
        return '';
      })
      .join('');
  }
  return '';
}

/** 从模型输出里截出第一个完整的 JSON 对象/数组（字符串内的括号不算），忽略后面的解释文字 */
function sliceFirstJson(body: string): string | null {
  const objStart = body.indexOf('{');
  const arrStart = body.indexOf('[');
  let start = objStart;
  let open = '{';
  let close = '}';
  if (arrStart >= 0 && (objStart < 0 || arrStart < objStart)) {
    start = arrStart;
    open = '[';
    close = ']';
  }
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < body.length; i += 1) {
    const ch = body[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return body.slice(start, i + 1);
    }
  }
  return null;
}

function extractJson(text: string): unknown {
  let body = text.trim();
  // glm-4.1v-thinking 等模型把推理过程放在  thinking 里、答案放在 <answer> 里；优先只取 <answer>
  const answerBlock = /<answer>([\s\S]*?)<\/answer>/i.exec(body);
  if (answerBlock) body = answerBlock[1]!.trim();
  body = body.replace(/ thinking[\s\S]*?<\/think>/gi, '').trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(body);
  if (fence) body = fence[1]!.trim();
  const slice = sliceFirstJson(body);
  if (!slice) throw new VisionError('BAD_MODEL_OUTPUT', '模型没有返回 JSON 结果，请重试或换一张更清晰的截图', 502);
  try {
    return JSON.parse(slice) as unknown;
  } catch {
    throw new VisionError('BAD_MODEL_OUTPUT', '模型返回的 JSON 无法解析，请重试或更换模型', 502);
  }
}

export interface ParseScreenshotOptions {
  image: string;
  apiKey: string;
  baseUrl?: string;
  model?: string;
}

interface ChatRequest {
  baseUrl: string;
  apiKey: string;
  model: string;
  image: string;
}

const REQUEST_TIMEOUT_MS = 55_000;
/** 瞬时网络失败（连接被重置、DNS 抖动等）的重试间隔；超时不重试，避免总耗时超过接口上限 */
const NETWORK_RETRY_DELAYS_MS = [250, 750];
const MAX_TOKENS_DEFAULT = 1024;
const MAX_TOKENS_THINKING = 4096;

function isTimeoutLike(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

function networkErrorDetail(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as Error & { cause?: { code?: string; message?: string } }).cause;
  const causeText = cause?.code || cause?.message;
  if (causeText && !error.message.includes(causeText)) return `${error.message}（${causeText}）`;
  return error.message;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** glm-4v-flash 等限制 max_tokens ∈ [1,1024]；glm-4.1v-thinking-flash 需要更大额度容纳思考过程 */
function maxTokensForModel(model: string): number {
  return /thinking/i.test(model) ? MAX_TOKENS_THINKING : MAX_TOKENS_DEFAULT;
}

/**
 * DeepSeek flash 是推理模型：默认关闭深度思考，避免 reasoning 耗尽视觉识别的 max_tokens 导致正文为空
 * （与对话路径一致，可用 DEEPSEEK_THINKING=on 显式开启）。
 */
function shouldDisableDeepSeekThinking(model: string): boolean {
  return /deepseek/i.test(model) && process.env.DEEPSEEK_THINKING?.trim() !== 'on';
}

/**
 * 直连 POST JSON（node:http/https），不读取 HTTP_PROXY/HTTPS_PROXY。
 * 本机常配了代理环境变量，Node/Next 的 fetch 在代理不可用时会直接 fetch failed；
 * 视觉模型接口本身可直连，因此 fetch 失败时用这里兜底重试一次。
 */
function postJsonDirect(url: URL, headers: Record<string, string>, body: string, timeoutMs: number): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        // 每次强制新建连接，避免复用到已被对端/中间设备悄悄断开的 keep-alive 连接
        agent: false,
        headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 502, body: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', reject);
      },
    );
    req.setTimeout(timeoutMs, () => {
      const err = new Error('vision request timeout');
      err.name = 'TimeoutError';
      req.destroy(err);
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function requestContent(req: ChatRequest, prompt: string, system: string = SYSTEM_PROMPT): Promise<string> {
  const endpoint = `${req.baseUrl}/chat/completions`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${req.apiKey}`,
  };
  const body = JSON.stringify({
    model: req.model,
    temperature: 0.1,
    max_tokens: maxTokensForModel(req.model),
    ...(shouldDisableDeepSeekThinking(req.model) ? { thinking: { type: 'disabled' } } : {}),
    messages: [
      { role: 'system', content: system },
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: req.image } },
        ],
      },
    ],
  });

  /** 单次请求：先 fetch，网络失败时改用全新 https 连接直连一次 */
  const requestOnce = async (): Promise<Response> => {
    try {
      return await fetch(endpoint, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      if (isTimeoutLike(error)) {
        throw new VisionError('MODEL_TIMEOUT', '视觉模型响应超时（55 秒），请重试', 504);
      }
      let directError: unknown = error;
      try {
        // fetch failed：可能是本机代理环境变量指向不可用代理，改用全新连接直连一次
        const direct = await postJsonDirect(new URL(endpoint), headers, body, REQUEST_TIMEOUT_MS);
        return new Response(direct.body, { status: direct.status });
      } catch (fallbackError) {
        if (isTimeoutLike(fallbackError)) {
          throw new VisionError('MODEL_TIMEOUT', '视觉模型响应超时（55 秒），请重试', 504);
        }
        directError = fallbackError;
      }
      const detail = networkErrorDetail(directError);
      console.warn('[vision] network request failed:', networkErrorDetail(error), '| direct:', detail);
      throw new VisionError('MODEL_UNREACHABLE', `无法连接视觉模型接口：${detail}`, 502);
    }
  };

  // 瞬时网络错误最多重试 2 次（每次都是全新连接）；超时不重试，避免总耗时失控
  let response: Response | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= NETWORK_RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt > 0) {
      const delay = NETWORK_RETRY_DELAYS_MS[attempt - 1] ?? 0;
      console.warn(`[vision] retry network request ${attempt}/${NETWORK_RETRY_DELAYS_MS.length} after ${delay}ms`);
      await sleep(delay);
    }
    try {
      response = await requestOnce();
      break;
    } catch (error) {
      lastError = error;
      if (!(error instanceof VisionError) || error.code !== 'MODEL_UNREACHABLE') throw error;
    }
  }
  if (!response) {
    throw lastError instanceof VisionError
      ? lastError
      : new VisionError('MODEL_UNREACHABLE', '无法连接视觉模型接口，请稍后重试', 502);
  }

  if (!response.ok) {
    let detail = '';
    try {
      const bodyText = await response.text();
      const errJson = JSON.parse(bodyText) as ChatCompletionResponse;
      detail = errJson.error?.message ?? bodyText.slice(0, 200);
    } catch {
      detail = '';
    }
    const hints: Record<number, string> = {
      401: 'API Key 无效或已过期',
      403: '没有访问该模型的权限',
      404: '接口地址或模型名不正确',
      429: '请求太频繁或额度不足',
    };
    const hint = hints[response.status] ?? `模型接口返回 HTTP ${response.status}`;
    console.warn(`[vision] model HTTP ${response.status}: ${detail.slice(0, 240)}`);
    throw new VisionError('MODEL_ERROR', detail ? `${hint}：${detail}` : hint, response.status === 429 ? 429 : 502);
  }

  let payload: ChatCompletionResponse;
  try {
    payload = (await response.json()) as ChatCompletionResponse;
  } catch {
    throw new VisionError('BAD_MODEL_OUTPUT', '模型接口返回了无法解析的响应', 502);
  }
  const text = extractText(payload.choices?.[0]?.message?.content);
  if (!text.trim()) throw new VisionError('BAD_MODEL_OUTPUT', '模型没有返回任何文字内容，请重试', 502);
  return text;
}

function parseBoardsWithRaw(text: string): { boards: VisionBoard[]; raws: z.infer<typeof boardSchema>[] } {
  const rawJson = extractJson(text);
  const parsedModel = modelSchema.safeParse(rawJson);
  if (!parsedModel.success) {
    throw new VisionError('BAD_MODEL_OUTPUT', '模型返回的 JSON 结构不符合要求，请重试或更换模型', 502);
  }
  const raws = parsedModel.data.boards;
  return { boards: raws.map((b, i) => buildBoard(b, i)), raws };
}

function parseBoards(text: string): VisionBoard[] {
  return parseBoardsWithRaw(text).boards;
}

// ---------- 竖屏手机截图兜底：逐手裁剪读取四家手牌 ----------

const HAND_READ_SYSTEM = '你是桥牌牌张识别器，只输出 JSON，不要解释。';
const HAND_READ_PROMPT = `图中是一手 13 张桥牌，牌从左到右叠成一条（后一张压住前一张，只露出窄条；最左或最右有一张完整露出，能同时看到它的两个角、中间的大花色图案）。关键：一张牌两个角印的是同一个点数，中间大花色也属于这一张牌——完整露出的那张只算 1 张，不要把它的右角或大花色当成额外的牌。请从最左到最右逐张读，正好 13 张。只输出 JSON：{"cards":["A♠","K♥",...共13个...]}；点数用 A K Q J 10 9 8 7 6 5 4 3 2，花色用 ♠ ♥ ♦ ♣。`;

type SeatHand = Record<Suit, string>;

/** 解析 "A♠" / "SA" / "10♥" 这类单张牌记号，返回 "S9" 形式 */
function parseCardToken(token: string): string | null {
  const t = token
    .trim()
    .toUpperCase()
    .replace(/10/g, 'T')
    .replace(/♠/g, 'S')
    .replace(/♥/g, 'H')
    .replace(/♣/g, 'C')
    .replace(/♦/g, 'D')
    .replace(/[^AKQJT98765432SHDC]/g, '');
  const ranks: string[] = [];
  const suits: string[] = [];
  for (const ch of t) {
    if ('AKQJT98765432'.includes(ch)) ranks.push(ch);
    else if ('SHDC'.includes(ch)) suits.push(ch);
  }
  if (ranks.length !== 1 || suits.length !== 1) return null;
  return `${suits[0]}${ranks[0]}`;
}

/** 由 "S9" 形式的逐张牌列表构造恰好 13 张无重复的整手牌；不合法返回 null */
function buildHandFromCards(cards: Iterable<string>): SeatHand | null {
  const set = new Set<string>();
  for (const card of cards) {
    if (/^[SHDC][AKQJT98765432]$/.test(card)) set.add(card);
  }
  if (set.size !== 13) return null;
  const hand: SeatHand = { S: '', H: '', D: '', C: '' };
  for (const suit of ['S', 'H', 'D', 'C'] as Suit[]) {
    const ranks = new Set([...set].filter((c) => c[0] === suit).map((c) => c[1]!));
    hand[suit] = [...RANK_ORDER].filter((r) => ranks.has(r)).join('');
  }
  return hand;
}

function splitCardTokens(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (typeof value === 'string') return value.split(/[\s,，、;/|]+/).filter(Boolean);
  return [];
}

/**
 * 由逐手模型的 JSON 得到一手 13 张无重复的牌；不合法返回 null。
 * 优先用逐张列表 cards（数组或空格分隔字符串）：模型偶尔把完整露出那张牌的两个角读成两张重复牌，去重后正好 13 张。
 */
function handFromRawJson(raw: unknown): SeatHand | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.cards !== undefined) {
    const tokens = splitCardTokens(rec.cards);
    if (tokens.length > 0) {
      const cards: string[] = [];
      for (const token of tokens) {
        const card = parseCardToken(token);
        if (card) cards.push(card);
      }
      const fromCards = buildHandFromCards(cards);
      if (fromCards) return fromCards;
    }
  }
  const hand = readHand(rec);
  const total = hand.S.length + hand.H.length + hand.D.length + hand.C.length;
  if (total !== 13) return null;
  return hand;
}

async function readHandFromCrop(req: ChatRequest, crop: string): Promise<SeatHand | null> {
  try {
    const text = await requestContent({ ...req, image: crop }, HAND_READ_PROMPT, HAND_READ_SYSTEM);
    return handFromRawJson(extractJson(text));
  } catch {
    return null;
  }
}

const RESCUE_SEATS: Seat[] = ['N', 'E', 'S', 'W'];

function handCardSet(hand: SeatHand): Set<string> {
  const set = new Set<string>();
  for (const suit of ['S', 'H', 'D', 'C'] as Suit[]) {
    for (const rank of hand[suit]) set.add(`${suit}${rank}`);
  }
  return set;
}

/** 三家各 13 张且互不相交时，用整副牌补出第四家（13 张） */
function complementHand(three: SeatHand[]): SeatHand | null {
  const used = new Set<string>();
  for (const hand of three) {
    if (hand.S.length + hand.H.length + hand.D.length + hand.C.length !== 13) return null;
    for (const card of handCardSet(hand)) {
      if (used.has(card)) return null;
      used.add(card);
    }
  }
  if (used.size !== 39) return null;
  const rest: string[] = [];
  for (const suit of ['S', 'H', 'D', 'C'] as Suit[]) {
    for (const rank of RANK_ORDER) {
      const card = `${suit}${rank}`;
      if (!used.has(card)) rest.push(card);
    }
  }
  return buildHandFromCards(rest);
}

/**
 * 判断当前四家读数：四家都合法且 52 张互不重复 → 直接采用；
 * 三家合法且互不相交 → 用补集推第四家（常见于被屏幕边缘裁切一家的情况）；
 * 否则返回冲突座位，供上层重读。
 */
function resolveRescueState(current: Partial<Record<Seat, SeatHand>>): { hands: Record<Seat, SeatHand> | null; conflictSeats: Set<Seat> } {
  const conflictSeats = new Set<Seat>();
  const present = RESCUE_SEATS.filter((seat) => current[seat]);
  for (let i = 0; i < present.length; i += 1) {
    for (let j = i + 1; j < present.length; j += 1) {
      const a = present[i]!;
      const b = present[j]!;
      const setA = handCardSet(current[a]!);
      let clash = false;
      for (const card of handCardSet(current[b]!)) {
        if (setA.has(card)) {
          clash = true;
          break;
        }
      }
      if (clash) {
        conflictSeats.add(a);
        conflictSeats.add(b);
      }
    }
  }
  if (present.length === 4 && conflictSeats.size === 0) {
    return { hands: current as Record<Seat, SeatHand>, conflictSeats };
  }
  if (present.length === 3 && conflictSeats.size === 0) {
    const missing = RESCUE_SEATS.find((seat) => !current[seat])!;
    const derived = complementHand(present.map((seat) => current[seat]!));
    if (derived) {
      return { hands: { ...current, [missing]: derived } as Record<Seat, SeatHand>, conflictSeats };
    }
  }
  return { hands: null, conflictSeats };
}

/**
 * 四边裁剪逐手识别：第一轮四家并发；若仍有缺失或冲突的家，最多再重读两轮；
 * 最终能拼出四家 52 张互不重复的牌局时才返回。
 */
async function rescueHandsFromEdges(req: ChatRequest, image: string): Promise<Record<Seat, SeatHand> | null> {
  let crops;
  try {
    crops = await cropEdgeHands(image);
  } catch {
    return null;
  }
  if (!crops) return null;
  const current: Partial<Record<Seat, SeatHand>> = {};
  const readSeat = async (seat: Seat) => {
    const hand = await readHandFromCrop(req, crops[seat]);
    if (hand) current[seat] = hand;
  };
  await Promise.all(RESCUE_SEATS.map((seat) => readSeat(seat)));
  for (let round = 0; round < 2; round += 1) {
    const state = resolveRescueState(current);
    if (state.hands) return state.hands;
    const retry = RESCUE_SEATS.filter((seat) => !current[seat] || state.conflictSeats.has(seat));
    if (retry.length === 0) break;
    await Promise.all(retry.map((seat) => readSeat(seat)));
  }
  return resolveRescueState(current).hands;
}

// ---------- 竖屏手机截图兜底：单独裁剪叫牌表逐格读取 ----------

const AUCTION_READ_SYSTEM = '你是桥牌叫牌表识别器，只输出 JSON，不要解释。';
const AUCTION_READ_PROMPT = `图中是一个桥牌叫牌表。请按“从上到下的每一行、每行内从左到右”的顺序，逐个读出每个彩色格子里的文字（第一行 dealer 左侧没有格子的列跳过）。PASS 按图上写成 "PASS"；花色符号 ♥ 写成 h，♠ 写成 s，♦ 写成 d，♣ 写成 c；NT 保持 NT；X 写成 X。只输出 JSON：{"cells":["2h","3NT","4h","PASS","PASS","X","PASS","PASS","PASS"]}。`;

/** 由逐格读取的 cells 得到合法且完整结束的叫牌序列；不合法返回 null */
function auctionTokensFromCells(raw: unknown, dealer: Seat): string[] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const cellsRaw = (raw as { cells?: unknown }).cells;
  if (!Array.isArray(cellsRaw)) return null;
  const cells: string[] = [];
  for (const cell of cellsRaw) {
    if (typeof cell !== 'string') return null;
    const text = cell.trim();
    if (text) cells.push(text.toUpperCase());
  }
  if (cells.length < 4) return null;
  const { tokens, invalid } = normalizeAuction(cells);
  if (invalid.length > 0 || tokens.length !== cells.length) return null;
  const calls = tokens.map((call) => ({ call }));
  if (!isAuctionLegal(calls, dealer)) return null;
  if (auctionEndIndex(calls) !== calls.length) return null;
  const last = tokens[tokens.length - 1];
  const endsWithPasses = tokens.length >= 4 && tokens.slice(-3).every((call) => call === 'Pass');
  if (last !== 'AP' && !endsWithPasses) return null;
  return tokens;
}

async function rescueAuctionFromCrop(req: ChatRequest, image: string, dealer: Seat): Promise<string[] | null> {
  let crop: string | null;
  try {
    crop = await cropAuctionTable(image);
  } catch {
    return null;
  }
  if (!crop) return null;
  const attempt = async (): Promise<string[] | null> => {
    try {
      const text = await requestContent({ ...req, image: crop }, AUCTION_READ_PROMPT, AUCTION_READ_SYSTEM);
      return auctionTokensFromCells(extractJson(text), dealer);
    } catch {
      return null;
    }
  };
  const firstTwo = await Promise.all([attempt(), attempt()]);
  for (const hit of firstTwo) if (hit) return hit;
  return attempt();
}

/** 牌张识别问题计数：PBN 未生成或存在张数/重复/校验问题时为正数 */
function dealProblemScore(boards: VisionBoard[]): number {
  let score = 0;
  for (const board of boards) {
    if (!board.pbn) score += 10;
    for (const issue of board.issues) {
      if (/识别到.*张|重复|未识别到四家手牌|牌局校验|叫牌/.test(issue)) score += 1;
    }
  }
  return score;
}

function repairIssueLines(boards: VisionBoard[]): string[] {
  const lines: string[] = [];
  boards.forEach((board, index) => {
    if (board.pbn) return;
    const name = boards.length > 1 ? `第 ${index + 1} 副：` : '';
    const issues = board.issues.filter(
      (issue) => !issue.includes('已按第') && !issue.includes('未识别到发牌方') && !issue.includes('未识别到局况'),
    );
    for (const issue of issues.slice(0, 8)) lines.push(`${name}${issue}`);
  });
  return lines;
}

export async function parseScreenshot(options: ParseScreenshotOptions): Promise<VisionParseResult> {
  const baseUrl = (options.baseUrl?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
  } catch {
    throw new VisionError('BAD_BASE_URL', '模型接口地址格式不正确', 400);
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new VisionError('BAD_BASE_URL', '模型接口地址只支持 http/https', 400);
  }
  const model = options.model?.trim() || 'gpt-4o-mini';
  const req: ChatRequest = { baseUrl, apiKey: options.apiKey, model, image: options.image };

  const started = Date.now();
  const labels: string[] = [];
  let firstText = await requestContent(req, USER_PROMPT);
  labels.push(`first=${Date.now() - started}ms`);
  let first: ReturnType<typeof parseBoardsWithRaw> | null = null;
  try {
    first = parseBoardsWithRaw(firstText);
  } catch (error) {
    // 小模型偶发输出无法解析的 JSON（如把 JSON 写坏、混入多余符号）；最多再请求两次通常就正常
    if (!(error instanceof VisionError) || error.code !== 'BAD_MODEL_OUTPUT') throw error;
    console.warn('[vision] first output unparsable, retrying:', firstText.slice(0, 500));
    let lastError: unknown = error;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      firstText = await requestContent(req, USER_PROMPT);
      try {
        first = parseBoardsWithRaw(firstText);
        lastError = null;
        break;
      } catch (retryError) {
        lastError = retryError;
        console.warn('[vision] retry output unparsable:', firstText.slice(0, 800));
        if (!(retryError instanceof VisionError) || retryError.code !== 'BAD_MODEL_OUTPUT') break;
      }
    }
    if (lastError || !first) throw lastError ?? error;
  }
  if (!first) throw new VisionError('BAD_MODEL_OUTPUT', '模型返回的 JSON 无法解析，请重试或更换模型', 502);
  let boards = first.boards;
  let best = boards;
  let bestRaws = first.raws;
  let bestScore = dealProblemScore(boards);
  let lastText = firstText;

  // 整图没生成有效牌局时（常见于竖屏手机截图：四家手牌是沿桌子四边摊开的一叠小扑克牌），
  // 按四边裁剪、左右转正、放大后逐手识别，四家合计 52 张无重复就采用这组手牌。
  if (best.length === 1 && !best[0]!.pbn) {
    const hands = await rescueHandsFromEdges(req, options.image);
    if (hands) {
      try {
        const mergedRaw = boardSchema.parse({ ...bestRaws[0], hands });
        const mergedBoard = buildBoard(mergedRaw, 0);
        if (mergedBoard.pbn) {
          best = [mergedBoard];
          bestRaws = [mergedRaw];
          bestScore = dealProblemScore(best);
          lastText = firstText;
        }
      } catch {
        /* 兜底失败则保留整图结果，交给下方修复流程 */
      }
    }
  }

  labels.push(`hands=${Date.now() - started}ms`);
  // 叫牌表读出的叫品不合法/不完整时（竖屏 App 的彩色方块叫牌表排版特殊），单独裁剪叫牌表逐格读取再校验
  if (best.length === 1 && best[0]!.issues.some((issue) => issue.includes('叫牌'))) {
    const auctionTokens = await rescueAuctionFromCrop(req, options.image, best[0]!.dealer);
    if (auctionTokens) {
      try {
        const mergedRaw = boardSchema.parse({
          ...bestRaws[0],
          auction: auctionTokens,
          contract: null,
          declarer: null,
          result: null,
        });
        const mergedBoard = buildBoard(mergedRaw, 0);
        const mergedScore = dealProblemScore([mergedBoard]);
        if (mergedBoard.pbn && mergedScore < bestScore) {
          best = [mergedBoard];
          bestRaws = [mergedRaw];
          bestScore = mergedScore;
        }
      } catch {
        /* 叫牌兜底失败则保留原结果 */
      }
    }
  }

  labels.push(`auction=${Date.now() - started}ms`);
  // 牌张校验未通过（张数不对 / 重复 / 缺牌）时，把问题反馈给模型再核对（最多两次），
  // 让小模型有机会修正串行、漏行或花色归属错误。
  // 整图完全没读出任何手牌（且逐手兜底也没成功）时不必重试：再问一次整图也读不出牌。
  const skipRepair = best.every((b) => !b.pbn && !b.cardsDetected);
  for (let attempt = 0; attempt < 2 && bestScore > 0 && !skipRepair; attempt += 1) {
    const issues = repairIssueLines(best);
    if (issues.length === 0) break;
    const repairPrompt = `${USER_PROMPT}

上一轮你输出的识别结果是：
${lastText.trim().slice(0, 4000)}

校验发现以下问题：
${issues.join('\n')}

请对照图片重新核对四家手牌（注意每家牌框每行最左侧的花色符号 ♠♥♦♣ 与字段 S/H/D/C 的对应；如果 hand 为空或不足 13 张，检查手牌是不是沿桌子四边摊开的一叠小扑克牌——上/下横排、左/右旋转 90°，逐张读牌角上的点数与花色，左右两家被屏幕边缘裁掉的牌也要把可见牌读出来），修正所有重复、缺牌、张数不符和花色归属错误；如果问题与叫牌有关，请重新逐行核对叫牌表的每个格子（— 是 Pass，= 是结束，不要漏格、并注意每个格子的列归属与表头顺序），修正叫牌过程、dealer 与推导出的定约，然后重新输出完整 JSON。`;
    try {
      const repairedText = await requestContent(req, repairPrompt);
      const repaired = parseBoardsWithRaw(repairedText);
      const score = dealProblemScore(repaired.boards);
      if (score < bestScore) {
        best = repaired.boards;
        bestRaws = repaired.raws;
        bestScore = score;
        lastText = repairedText;
      }
    } catch {
      // 二次核对失败（如超时、输出格式异常）时保留当前最佳结果，由前端展示问题列表
      break;
    }
  }
  boards = best;
  labels.push(`total=${Date.now() - started}ms`, `score=${bestScore}`, `rounds=${labels.length}`);
  console.info('[vision]', labels.join(' '));

  return { boards, model, ms: Date.now() - started };
}
