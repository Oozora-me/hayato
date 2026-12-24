import { parseCardToken, SEAT_NAME } from './cards';
import {
  dealerForBoardNo,
  deriveContract,
  normalizeVulnerability,
  parseCallToken,
  parseSeatToken,
  vulnerabilityForBoardNo,
} from './auction';
import type {
  AuctionCall,
  Board,
  Diagnostic,
  Hands,
  ParseResult,
  PlayCard,
  Seat,
  Vulnerability,
} from './types';
import { emptyHands, nextSeat, parseDeal } from './cards';

/** 常见 PBN 标签的规范大小写 */
const CANONICAL_TAGS: Record<string, string> = {
  event: 'Event', site: 'Site', date: 'Date', round: 'Round', table: 'Table', room: 'Room',
  board: 'Board', west: 'West', north: 'North', east: 'East', south: 'South',
  dealer: 'Dealer', vulnerable: 'Vulnerable', deal: 'Deal', scoring: 'Scoring',
  declarer: 'Declarer', contract: 'Contract', result: 'Result', score: 'Score',
  competition: 'Competition', eventdate: 'EventDate', annotator: 'Annotator',
  application: 'Application', optimumscore: 'OptimumScore', tournament: 'Tournament',
  session: 'Session', stage: 'Stage', section: 'Section', home: 'Home', visit: 'Visit',
  homepair: 'HomePair', visitpair: 'VisitPair', players: 'Players', category: 'Category',
};

export function canonicalTagName(name: string): string {
  return CANONICAL_TAGS[name.toLowerCase()] ?? name;
}

/** 归一化后的标签键（用于不区分大小写查询） */
export function normalizeTagKey(name: string): string {
  return canonicalTagName(name).toLowerCase();
}

const TAG_LINE = /^\[\s*([A-Za-z][A-Za-z0-9_-]*)\s+"((?:[^"\\]|\\.)*)"\s*\]\s*$/;
/** 出现在 Auction / Play 段之后仍属于当前牌局的辅助标签（不触发新牌局） */
const AUX_TAGS = new Set([
  'note', 'optimumscore', 'optimumresulttable', 'actiontable', 'resulttable',
  'competition', 'eventdate', 'annotator', 'application', 'score', 'scoring',
  'contract', 'declarer', 'result', 'tournament', 'session', 'stage', 'section',
]);

export function unescapePbnString(value: string): string {
  return value.replace(/\\(["\\])/g, '$1');
}

type Section = 'tags' | 'auction' | 'play';

interface Builder {
  tags: Record<string, string>;
  dealRaw?: string;
  dealLine?: number;
  auctionTag?: string;
  auctionLine?: number;
  playTag?: string;
  playLine?: number;
  notes: Record<string, string>;
  auction: AuctionCall[];
  callNoteRefs: (number | undefined)[];
  auctionStar: boolean;
  play: PlayCard[];
  playNoteRefs: (number | undefined)[];
  playStar: boolean;
  comments: string[];
  section: Section;
  firstLine: number;
}

function newBuilder(line: number): Builder {
  return {
    tags: {},
    notes: {},
    auction: [],
    callNoteRefs: [],
    auctionStar: false,
    play: [],
    playNoteRefs: [],
    playStar: false,
    comments: [],
    section: 'tags',
    firstLine: line,
  };
}

function hasContent(b: Builder): boolean {
  return (
    Object.keys(b.tags).length > 0 ||
    b.dealRaw !== undefined ||
    b.auction.length > 0 ||
    b.auctionTag !== undefined ||
    b.play.length > 0 ||
    b.playTag !== undefined ||
    Object.keys(b.notes).length > 0
  );
}

function stripTrailingComment(line: string): { code: string; comment?: string } {
  // 标签行以内不做 ; 注释拆分（值里可能含分号）；仅用于正文行
  const idx = line.indexOf(';');
  if (idx >= 0) return { code: line.slice(0, idx), comment: line.slice(idx + 1).trim() };
  return { code: line };
}

type InlineItem = { kind: 'token'; value: string } | { kind: 'comment'; value: string };

/** 把一行正文（Auction / Play）拆成 token 与 {注释} 序列 */
function lexLine(line: string): InlineItem[] {
  const items: InlineItem[] = [];
  let buf = '';
  let i = 0;
  const flush = () => {
    const parts = buf.split(/\s+/).filter(Boolean);
    for (const p of parts) items.push({ kind: 'token', value: p });
    buf = '';
  };
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === '{') {
      flush();
      const end = line.indexOf('}', i + 1);
      if (end < 0) {
        items.push({ kind: 'comment', value: line.slice(i + 1).trim() });
        i = line.length;
      } else {
        items.push({ kind: 'comment', value: line.slice(i + 1, end).trim() });
        i = end + 1;
      }
    } else {
      buf += ch;
      i += 1;
    }
  }
  flush();
  return items;
}

interface ParsedPlayToken {
  card: string | null;
  suffix?: string;
  noteRef?: number;
  nags?: number[];
  irregular?: string;
}

/** 解析单个出牌 token：- 或 SA / S10 / ♠A 等，带 ! ? =n= $n ^R 注解 */
export function parsePlayToken(raw: string): ParsedPlayToken | null {
  let token = raw.trim();
  if (!token) return null;

  let irregular: string | undefined;
  const prefix = /^\^([A-Za-z]+)/.exec(token);
  if (prefix) {
    irregular = `^${prefix[1]!.toUpperCase()}`;
    token = token.slice(prefix[0].length);
  }

  let suffix: string | undefined;
  let noteRef: number | undefined;
  const nags: number[] = [];

  let changed = true;
  while (changed) {
    changed = false;
    const suffixIrr = /\^([A-Za-z]+)\s*$/.exec(token);
    if (suffixIrr) {
      irregular = irregular ?? `^${suffixIrr[1]!.toUpperCase()}`;
      token = token.slice(0, suffixIrr.index);
      changed = true;
      continue;
    }
    const nag = /\s*\$(\d+)\s*$/.exec(token);
    if (nag) {
      nags.unshift(Number(nag[1]));
      token = token.slice(0, nag.index);
      changed = true;
      continue;
    }
    const note = /\s*=(\d+)=\s*$/.exec(token);
    if (note) {
      noteRef = Number(note[1]);
      token = token.slice(0, note.index);
      changed = true;
      continue;
    }
    const suf = /\s*(!!|\?\?|!\?|\?!|!|\?)\s*$/.exec(token);
    if (suf) {
      suffix = suf[1];
      token = token.slice(0, suf.index);
      changed = true;
    }
  }
  token = token.trim();
  if (!token) return null;

  let card: string | null;
  if (token === '-' || token === '--') {
    card = null;
  } else {
    card = parseCardToken(token);
    if (!card) return null;
  }

  const out: ParsedPlayToken = { card };
  if (suffix) out.suffix = suffix;
  if (noteRef !== undefined) out.noteRef = noteRef;
  if (nags.length) out.nags = nags;
  if (irregular) out.irregular = irregular;
  return out;
}

/** 把累积的 Builder 定稿为 Board，并追加诊断 */
function finalizeBoard(b: Builder, boardIndex: number, diagnostics: Diagnostic[]): Board | null {
  if (!hasContent(b)) return null;

  const tags: Record<string, string> = {};
  for (const [k, v] of Object.entries(b.tags)) tags[canonicalTagName(k)] = v;

  const boardNoRaw = tags.Board ?? '';
  const boardNo = Number.parseInt(boardNoRaw.replace(/[^\d]/g, ''), 10);
  const hasBoardNo = Number.isFinite(boardNo) && boardNo > 0;

  // Dealer
  const dealerFromTag = parseSeatToken(tags.Dealer);
  let dealer: Seat;
  if (dealerFromTag) {
    dealer = dealerFromTag;
    tags.Dealer = dealerFromTag;
  } else {
    dealer = hasBoardNo ? dealerForBoardNo(boardNo) : 'N';
    if (tags.Dealer !== undefined) {
      diagnostics.push({
        level: 'warn', boardIndex, line: b.firstLine,
        message: `无法识别的 Dealer 标签 "${tags.Dealer}"，已按牌号推导为 ${SEAT_NAME[dealer]}`,
      });
    } else {
      diagnostics.push({
        level: 'info', boardIndex, line: b.firstLine,
        message: `缺少 Dealer 标签，已按牌号推导为 ${SEAT_NAME[dealer]}`,
      });
    }
    tags.Dealer = dealer;
  }

  // Vulnerable
  const vulFromTag = normalizeVulnerability(tags.Vulnerable);
  let vulnerable: Vulnerability;
  if (vulFromTag) {
    vulnerable = vulFromTag;
    tags.Vulnerable = vulFromTag;
  } else {
    vulnerable = hasBoardNo ? vulnerabilityForBoardNo(boardNo) : 'None';
    if (tags.Vulnerable !== undefined) {
      diagnostics.push({
        level: 'warn', boardIndex, line: b.firstLine,
        message: `无法识别的 Vulnerable 标签 "${tags.Vulnerable}"，已按牌号推导为 ${vulnerable}`,
      });
    } else {
      diagnostics.push({
        level: 'info', boardIndex, line: b.firstLine,
        message: `缺少 Vulnerable 标签，已按牌号推导为 ${vulnerable}`,
      });
    }
    tags.Vulnerable = vulnerable;
  }

  // Deal
  let deal: Hands = emptyHands();
  let hasDeal = false;
  if (b.dealRaw !== undefined) {
    const parsed = parseDeal(b.dealRaw);
    deal = parsed.hands;
    for (const message of parsed.errors) {
      diagnostics.push({ level: 'error', boardIndex, line: b.dealLine, message: `Deal：${message}` });
    }
    hasDeal = parsed.errors.length === 0;
  } else {
    diagnostics.push({ level: 'warn', boardIndex, line: b.firstLine, message: '该副牌缺少 Deal 标签（无牌型数据）' });
  }

  // Auction
  const auctionStart: Seat = parseSeatToken(b.auctionTag) ?? dealer;
  if (b.auctionTag !== undefined && !parseSeatToken(b.auctionTag)) {
    diagnostics.push({
      level: 'warn', boardIndex, line: b.auctionLine,
      message: `Auction 起始方位无法识别："${b.auctionTag}"，已按 Dealer 处理`,
    });
  }

  const auction: AuctionCall[] = b.auction.map((call, i) => {
    const ref = b.callNoteRefs[i];
    if (ref === undefined) return call;
    const text = b.notes[String(ref)];
    if (text === undefined) {
      diagnostics.push({
        level: 'warn', boardIndex, line: b.auctionLine,
        message: `叫牌注释引用 =${ref}= 没有对应的 [Note] 标签`,
      });
      return call;
    }
    return { ...call, note: text };
  });

  // Play
  let playStart: Seat | null = parseSeatToken(b.playTag);
  if (b.playTag !== undefined && !playStart) {
    diagnostics.push({
      level: 'warn', boardIndex, line: b.playLine,
      message: `Play 起始方位无法识别："${b.playTag}"，已按庄家左手处理`,
    });
  }
  if (!playStart) {
    // 没有 Play 标签时：优先用 Declarer 标签，其次由叫牌推导庄家，最后才回退发牌方左手
    const declarer = parseSeatToken(tags.Declarer) ?? deriveContract(auction, auctionStart)?.declarer ?? null;
    playStart = nextSeat(declarer ?? dealer);
  }

  const play: PlayCard[] = b.play.map((card, i) => {
    const ref = b.playNoteRefs[i];
    if (ref === undefined) return card;
    const text = b.notes[String(ref)];
    if (text === undefined) {
      diagnostics.push({
        level: 'warn', boardIndex, line: b.playLine,
        message: `出牌注释引用 =${ref}= 没有对应的 [Note] 标签`,
      });
      return card;
    }
    return { ...card, note: text };
  });

  return {
    tags,
    deal,
    hasDeal,
    auction,
    auctionStart,
    play,
    playStart,
    notes: { ...b.notes },
    comments: [...b.comments],
  };
}

/**
 * 解析 PBN 文本（可包含多副牌）。
 * 对不规范输入保持宽容：尽量保留可解析内容，并通过 diagnostics 报告问题。
 */
export function parsePbn(input: string, _options?: { sourceName?: string }): ParseResult {
  const diagnostics: Diagnostic[] = [];
  const boards: Board[] = [];

  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  let current: Builder | null = null;
  let boardIndex = -1;

  const flush = () => {
    if (!current) return;
    const board = finalizeBoard(current, boardIndex, diagnostics);
    if (board) boards.push(board);
    current = null;
  };

  const startNew = (line: number) => {
    flush();
    current = newBuilder(line);
    boardIndex = boards.length;
  };

  for (let li = 0; li < lines.length; li += 1) {
    const lineNo = li + 1;
    const rawLine = lines[li]!;
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // PBN 转义行 / 指令
    if (trimmed.startsWith('%')) continue;

    // 标签行
    const tagMatch = TAG_LINE.exec(trimmed);
    if (tagMatch) {
      const rawName = tagMatch[1]!;
      const value = unescapePbnString(tagMatch[2]!).trim();
      const keyLower = rawName.toLowerCase();

      // 需要新开一副牌？
      if (current) {
        const b: Builder = current;
        const playTransition = b.section === 'auction' && keyLower === 'play';
        if (playTransition || (AUX_TAGS.has(keyLower) && b.section !== 'tags')) {
          // Auction -> Play 属于同一副牌；Auction/Play 之后的辅助标签也归属当前牌局
          if (AUX_TAGS.has(keyLower)) {
            // 留在当前牌局
          }
        } else if (b.section !== 'tags') {
          // Auction / Play 之后的未知标签，视为下一副牌的开始
          startNew(lineNo);
        } else if (AUX_TAGS.has(keyLower)) {
          // 标签区里的辅助标签（如 Note / OptimumScore），不触发新牌
        } else if (hasContent(b) && ((keyLower === 'event' && Object.keys(b.tags).length > 0)
          || Object.keys(b.tags).some((k) => k.toLowerCase() === keyLower))) {
          startNew(lineNo);
        }
      } else {
        startNew(lineNo);
      }
      const b = current!;

      if (keyLower === 'note') {
        const m = /^#?(\d+)\s*[=:]\s*(.*)$/.exec(value);
        if (m) b.notes[m[1]!] = m[2]!.trim();
        else {
          diagnostics.push({
            level: 'warn', boardIndex: Math.max(0, boardIndex), line: lineNo,
            message: `[Note] 格式应为 "序号=说明"，实际为 "${value}"`,
          });
        }
        continue;
      }
      if (keyLower === 'auction') {
        b.auctionTag = value;
        b.auctionLine = lineNo;
        b.section = 'auction';
        continue;
      }
      if (keyLower === 'play') {
        b.playTag = value;
        b.playLine = lineNo;
        b.section = 'play';
        continue;
      }
      if (keyLower === 'deal') {
        b.dealRaw = value;
        b.dealLine = lineNo;
        b.tags.Deal = value;
        continue;
      }
      if (AUX_TAGS.has(keyLower)) {
        // 最优结果表等：原样保留在标签中，不参与编辑
        b.tags[canonicalTagName(rawName)] = value;
        continue;
      }
      b.tags[canonicalTagName(rawName)] = value;
      continue;
    }

    // 非标签行：先剥离行尾 ; 注释
    const { code, comment } = stripTrailingComment(rawLine);
    const trimmedCode = code.trim();
    if (comment) {
      const builder = current as Builder | null;
      if (builder) builder.comments.push(comment);
      continue;
    }
    if (!trimmedCode) continue;

    if (!current) {
      // 文件头部的零散文本（如 "PBN 2.1"）静默忽略，其余给出提示
      if (!/^pbn\b/i.test(trimmedCode)) {
        diagnostics.push({ level: 'warn', line: lineNo, message: `标签区之前的未知内容："${trimmedCode.slice(0, 40)}"` });
      }
      continue;
    }

    const b: Builder = current;
    if (b.section === 'tags') {
      diagnostics.push({
        level: 'warn', boardIndex: Math.max(0, boardIndex), line: lineNo,
        message: `标签区出现无法识别的内容："${trimmedCode.slice(0, 60)}"`,
      });
      continue;
    }

    const items = lexLine(trimmedCode);
    let pendingIrregular: string | undefined;

    for (const item of items) {
      if (item.kind === 'comment') {
        const textComment = item.value;
        if (!textComment) continue;
        if (b.section === 'auction' && b.auction.length > 0) {
          const last = b.auction[b.auction.length - 1]!;
          if (!last.note) last.note = textComment;
          else b.comments.push(textComment);
        } else if (b.section === 'play' && b.play.length > 0) {
          const last = b.play[b.play.length - 1]!;
          if (!last.note) last.note = textComment;
          else b.comments.push(textComment);
        } else {
          b.comments.push(textComment);
        }
        continue;
      }

      const token = item.value;

      if (b.section === 'auction') {
        if (token === '*') {
          b.auctionStar = true;
          continue;
        }
        if (b.auctionStar) {
          diagnostics.push({ level: 'warn', boardIndex: Math.max(0, boardIndex), line: lineNo, message: `Auction 结束标记 * 之后仍有内容："${token}"` });
          continue;
        }
        // 纯注释引用 token：=n= / $n
        const pureNote = /^=(\d+)=$/.exec(token);
        if (pureNote) {
          const idx = b.auction.length - 1;
          if (idx >= 0) b.callNoteRefs[idx] = Number(pureNote[1]);
          else diagnostics.push({ level: 'warn', boardIndex: Math.max(0, boardIndex), line: lineNo, message: `注释引用 ${token} 之前没有叫品` });
          continue;
        }
        const pureNag = /^\$(\d+)$/.exec(token);
        if (pureNag) {
          const idx = b.auction.length - 1;
          if (idx >= 0) {
            const prev = b.auction[idx]!;
            b.auction[idx] = { ...prev, nags: [...(prev.nags ?? []), Number(pureNag[1])] };
          }
          continue;
        }
        const pureIrr = /^\^([A-Za-z]+)$/.exec(token);
        if (pureIrr) {
          pendingIrregular = `^${pureIrr[1]!.toUpperCase()}`;
          continue;
        }

        const parsed = parseCallToken(token);
        if (!parsed) {
          diagnostics.push({ level: 'error', boardIndex: Math.max(0, boardIndex), line: lineNo, message: `无法识别的叫牌："${token}"` });
          continue;
        }
        const call: AuctionCall = { call: parsed.call };
        if (parsed.suffix) call.suffix = parsed.suffix;
        if (parsed.nags?.length) call.nags = [...parsed.nags];
        if (parsed.irregular ?? pendingIrregular) call.irregular = parsed.irregular ?? pendingIrregular;
        pendingIrregular = undefined;
        b.auction.push(call);
        b.callNoteRefs.push(parsed.noteRef);
        continue;
      }

      // play 段
      if (token === '*') {
        b.playStar = true;
        continue;
      }
      if (b.playStar) {
        diagnostics.push({ level: 'warn', boardIndex: Math.max(0, boardIndex), line: lineNo, message: `Play 结束标记 * 之后仍有内容："${token}"` });
        continue;
      }
      const pureNote = /^=(\d+)=$/.exec(token);
      if (pureNote) {
        const idx = b.play.length - 1;
        if (idx >= 0) b.playNoteRefs[idx] = Number(pureNote[1]);
        continue;
      }
      const pureNag = /^\$(\d+)$/.exec(token);
      if (pureNag) {
        const idx = b.play.length - 1;
        if (idx >= 0) {
          const prev = b.play[idx]!;
          b.play[idx] = { ...prev, nags: [...(prev.nags ?? []), Number(pureNag[1])] };
        }
        continue;
      }
      const pureIrr = /^\^([A-Za-z]+)$/.exec(token);
      if (pureIrr) {
        pendingIrregular = `^${pureIrr[1]!.toUpperCase()}`;
        continue;
      }
      const parsed = parsePlayToken(token);
      if (!parsed) {
        diagnostics.push({ level: 'error', boardIndex: Math.max(0, boardIndex), line: lineNo, message: `无法识别的出牌："${token}"` });
        continue;
      }
      const card: PlayCard = { card: parsed.card };
      if (parsed.suffix) card.suffix = parsed.suffix;
      if (parsed.nags?.length) card.nags = [...parsed.nags];
      if (parsed.irregular ?? pendingIrregular) card.irregular = parsed.irregular ?? pendingIrregular;
      pendingIrregular = undefined;
      b.play.push(card);
      b.playNoteRefs.push(parsed.noteRef);
    }
  }

  flush();

  return { boards, diagnostics };
}

/** 解析并只返回牌局数组（便捷函数） */
export function parsePbnBoards(input: string): Board[] {
  return parsePbn(input).boards;
}

/** 生成空牌局（用于"新建牌局"） */
export function createEmptyBoard(boardNo = 1): Board {
  return {
    tags: {
      Board: String(boardNo),
      Dealer: dealerForBoardNo(boardNo),
      Vulnerable: vulnerabilityForBoardNo(boardNo),
    },
    deal: emptyHands(),
    hasDeal: false,
    auction: [],
    auctionStart: dealerForBoardNo(boardNo),
    play: [],
    playStart: nextSeat(dealerForBoardNo(boardNo)),
    notes: {},
    comments: [],
  };
}
