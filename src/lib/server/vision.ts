import { z } from 'zod';
import {
  dealerForBoardNo,
  formatContractTag,
  normalizeVulnerability,
  parseCallToken,
  parseContractTag,
  vulnerabilityForBoardNo,
} from '@/lib/core/auction';
import { parsePbn } from '@/lib/core/pbn';
import { serializeBoard } from '@/lib/core/serialize';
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

function readHand(raw: unknown): Record<Suit, string> {
  const out: Record<Suit, string> = { ...EMPTY_HAND };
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
  if (!Array.isArray(raw)) return { tokens: [], invalid: [] };
  const tokens: string[] = [];
  const invalid: string[] = [];
  for (const item of raw) {
    const text = typeof item === 'string' ? item.trim() : '';
    if (!text) continue;
    const parsed = parseCallToken(text);
    if (!parsed) {
      invalid.push(text);
      continue;
    }
    tokens.push(parsed.call);
  }
  return { tokens, invalid };
}

function handText(hand: Record<Suit, string>): string {
  return [hand.S, hand.H, hand.D, hand.C].map((ranks) => ranks || '-').join('.');
}

function buildBoard(raw: z.infer<typeof boardSchema>, index: number): VisionBoard {
  const issues: string[] = [];

  const boardNoRaw = typeof raw.boardNo === 'string' ? Number.parseInt(raw.boardNo, 10) : raw.boardNo;
  const boardNo = typeof boardNoRaw === 'number' && Number.isFinite(boardNoRaw) && boardNoRaw > 0 && boardNoRaw <= 999
    ? Math.round(boardNoRaw)
    : index + 1;

  const detectedDealer = normalizeSeat(raw.dealer);
  const dealer = detectedDealer ?? dealerForBoardNo(boardNo);
  const dealerAssumed = !detectedDealer;
  if (dealerAssumed) issues.push(`未识别到发牌方，已按第 ${boardNo} 副默认 ${dealer} 家发牌`);

  const detectedVul = normalizeVul(raw.vul ?? raw.vulnerable);
  const vulnerable = detectedVul ?? vulnerabilityForBoardNo(boardNo);
  const vulAssumed = !detectedVul;
  if (vulAssumed) issues.push(`未识别到局况，已按第 ${boardNo} 副默认「${vulnerable === 'None' ? '无局' : vulnerable === 'All' ? '双有' : vulnerable === 'NS' ? '南北有局' : '东西有局'}」`);

  const contract = normalizeContract(raw.contract);
  let declarer = normalizeSeat(raw.declarer);
  if (contract && !declarer) {
    issues.push(`识别到定约 ${contract}，但未识别到庄家，导入后请在编辑器中指定`);
  }
  if (!contract && declarer) declarer = null;

  let result = normalizeResult(raw.result);
  if (result !== null && !contract) {
    issues.push(`识别到结果 ${result} 墩，但没有定约，已忽略结果`);
    result = null;
  }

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

  const { tokens: auctionTokens, invalid: invalidCalls } = normalizeAuction(raw.auction);
  let auctionIncluded = false;
  if (invalidCalls.length > 0) {
    issues.push(`叫牌记录含有无法识别的叫品（${invalidCalls.slice(0, 4).join('、')}），已忽略整段叫牌记录`);
  } else if (auctionTokens.length >= 4) {
    auctionIncluded = true;
  } else if (auctionTokens.length > 0) {
    issues.push('叫牌记录不完整（少于 4 个叫品），已忽略');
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

const SYSTEM_PROMPT = `你是桥牌牌局截图识别器，只输出 JSON，不要输出解释或 markdown 代码块。`;

const USER_PROMPT = `识别图片中的桥牌牌局，只输出一个 JSON：
{"boards":[{"boardNo":null,"dealer":null,"vul":null,"contract":null,"declarer":null,"result":null,"hands":{"N":{"S":"","H":"","D":"","C":""},"E":{"S":"","H":"","D":"","C":""},"S":{"S":"","H":"","D":"","C":""},"W":{"S":"","H":"","D":"","C":""}},"auction":[],"confidence":"high","notes":""}]}
要求：
- 牌桌布局：N上、W左、E右、S下。每家白框内从上到下依次是 ♠黑桃S、♥红心H、♦方块D、♣梅花C 四行；10 写作 T。
- 每行牌只抄到对应花色字段，不要把一行抄到另一个花色；每家恰好 13 张，四家共 52 张互不重复。
- 图上没有明确显示的 boardNo/dealer/vul/contract/declarer/result 填 null，不要猜测；dealer/declarer 用 N/E/S/W；vul 用 None/NS/EW/Both；contract 如 4S/3NT/4HX/Pass；result 是庄家拿到墩数（0-13）。
- auction 按先后顺序列出叫品（Pass/X/XX/1C..7NT），没有叫牌就不要输出该字段或填空数组。
- 只输出 JSON，不要 markdown 或解释。`;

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

function extractJson(text: string): unknown {
  let body = text.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(body);
  if (fence) body = fence[1]!.trim();
  const objStart = body.indexOf('{');
  const arrStart = body.indexOf('[');
  let start = objStart;
  let endChar = '}';
  if (arrStart >= 0 && (objStart < 0 || arrStart < objStart)) {
    start = arrStart;
    endChar = ']';
  }
  const end = body.lastIndexOf(endChar);
  if (start < 0 || end <= start) throw new VisionError('BAD_MODEL_OUTPUT', '模型没有返回 JSON 结果，请重试或换一张更清晰的截图', 502);
  const slice = body.slice(start, end + 1);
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
const MAX_TOKENS_LIMIT = 1024;

async function requestContent(req: ChatRequest, prompt: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${req.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${req.apiKey}`,
      },
      body: JSON.stringify({
        model: req.model,
        temperature: 0.1,
        // 智谱 glm-4v-flash 等模型限制 max_tokens ∈ [1, 1024]，超出会返回 HTTP 400
        max_tokens: MAX_TOKENS_LIMIT,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: req.image } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new VisionError('MODEL_TIMEOUT', '视觉模型响应超时（55 秒），请重试', 504);
    }
    throw new VisionError('MODEL_UNREACHABLE', `无法连接视觉模型接口：${error instanceof Error ? error.message : String(error)}`, 502);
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

function parseBoards(text: string): VisionBoard[] {
  const rawJson = extractJson(text);
  const parsedModel = modelSchema.safeParse(rawJson);
  if (!parsedModel.success) {
    throw new VisionError('BAD_MODEL_OUTPUT', '模型返回的 JSON 结构不符合要求，请重试或更换模型', 502);
  }
  return parsedModel.data.boards.map((b, i) => buildBoard(b, i));
}

/** 牌张识别问题计数：PBN 未生成或存在张数/重复/校验问题时为正数 */
function dealProblemScore(boards: VisionBoard[]): number {
  let score = 0;
  for (const board of boards) {
    if (!board.pbn) score += 10;
    for (const issue of board.issues) {
      if (/识别到.*张|重复|未识别到四家手牌|牌局校验/.test(issue)) score += 1;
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
  const firstText = await requestContent(req, USER_PROMPT);
  let boards = parseBoards(firstText);

  // 牌张校验未通过（张数不对 / 重复 / 缺牌）时，把问题反馈给模型再核对（最多两次），
  // 让小模型有机会修正串行、漏行或花色归属错误。
  let best = boards;
  let bestScore = dealProblemScore(boards);
  let lastText = firstText;
  for (let attempt = 0; attempt < 2 && bestScore > 0; attempt += 1) {
    const issues = repairIssueLines(best);
    if (issues.length === 0) break;
    const repairPrompt = `${USER_PROMPT}

上一轮你输出的识别结果是：
${lastText.trim().slice(0, 4000)}

校验发现以下问题：
${issues.join('\n')}

请对照图片重新逐行核对四家手牌（注意每家牌框每行最左侧的花色符号 ♠♥♦♣ 与字段 S/H/D/C 的对应），修正所有重复、缺牌、张数不符和花色归属错误，然后重新输出完整 JSON。`;
    try {
      const repairedText = await requestContent(req, repairPrompt);
      const repaired = parseBoards(repairedText);
      const score = dealProblemScore(repaired);
      if (score < bestScore) {
        best = repaired;
        bestScore = score;
        lastText = repairedText;
      }
    } catch {
      // 二次核对失败（如超时、输出格式异常）时保留当前最佳结果，由前端展示问题列表
      break;
    }
  }
  boards = best;

  return { boards, model, ms: Date.now() - started };
}
