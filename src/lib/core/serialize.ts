import { CALL_NAG_BY_SUFFIX, PLAY_NAG_BY_SUFFIX, callToToken } from './auction';
import { dealToPbn } from './cards';
import { canonicalTagName } from './pbn';
import type { AuctionCall, Board, PlayCard } from './types';

const TAG_ORDER = [
  'Event', 'Site', 'Date', 'Round', 'Table', 'Room', 'Board',
  'West', 'North', 'East', 'South',
  'Dealer', 'Vulnerable', 'Deal', 'Scoring', 'Declarer', 'Contract', 'Result', 'Score',
];

const NEVER_ECHO = new Set([
  'deal', 'auction', 'play', 'note', 'optimumscore', 'optimumresulttable', 'actiontable', 'resulttable',
]);

/** 按 PBN 2.1 字符串规则转义：反斜杠、双引号，换行折为空格 */
export function escapePbnString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

export function tagLine(name: string, value: string): string {
  return `[${name} "${escapePbnString(value)}"]`;
}

function collectNags(nags: number[] | undefined, suffix: string | undefined, table: Record<string, number>): number[] {
  const suffixNag = suffix ? table[suffix] : undefined;
  const set = new Set<number>(nags ?? []);
  if (suffixNag !== undefined) set.delete(suffixNag);
  return [...set].sort((a, b) => a - b);
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function auctionToken(call: AuctionCall, noteNo: number | undefined): string {
  let token = callToToken(call, noteNo);
  // callToToken 已附加后缀与 NAG；不重复附加，直接返回
  return token;
}

function playToken(card: PlayCard, noteNo: number | undefined): string {
  let token = card.card ?? '-';
  if (card.suffix) token += card.suffix;
  if (noteNo !== undefined) token += ` =${noteNo}=`;
  for (const nag of card.nags ?? []) token += ` $${nag}`;
  return token;
}

/** 将单副牌序列化为 PBN 文本（标签按规范顺序输出，牌局之间空行分隔） */
export function serializeBoard(board: Board): string {
  const lines: string[] = [];
  const tags = board.tags;
  const emitted = new Set<string>();

  const pushTag = (name: string, value: string | undefined) => {
    if (value === undefined || value === null || value === '') return;
    lines.push(tagLine(name, value));
    emitted.add(name.toLowerCase());
  };

  for (const name of TAG_ORDER) {
    if (name === 'Deal') {
      if (board.hasDeal) pushTag('Deal', dealToPbn(board.deal, 'N'));
      continue;
    }
    const key = Object.keys(tags).find((k) => k.toLowerCase() === name.toLowerCase());
    pushTag(name, key !== undefined ? tags[key] : undefined);
  }

  // 其余扩展标签（原样保留）
  const extras = Object.keys(tags)
    .filter((k) => !NEVER_ECHO.has(k.toLowerCase()) && !TAG_ORDER.some((t) => t.toLowerCase() === k.toLowerCase()))
    .sort((a, b) => a.localeCompare(b));
  for (const key of extras) pushTag(canonicalTagName(key), tags[key]);

  const noteLines: string[] = [];
  let noteNo = 0;
  const nextNoteNo = (note: string | undefined): number | undefined => {
    if (!note || !note.trim()) return undefined;
    noteNo += 1;
    noteLines.push(tagLine('Note', `${noteNo}=${note.trim()}`));
    return noteNo;
  };

  // Auction
  if (board.auction.length > 0) {
    const tokens: string[] = [];
    for (const call of board.auction) {
      const n = nextNoteNo(call.note);
      const nags = collectNags(call.nags, call.suffix, CALL_NAG_BY_SUFFIX);
      let token = auctionToken({ ...call, nags: undefined }, n);
      for (const nag of nags) token += ` $${nag}`;
      if (call.irregular) tokens.push(call.irregular);
      tokens.push(token);
    }
    lines.push(tagLine('Auction', board.auctionStart));
    for (const row of chunk(tokens, 4)) lines.push(row.join(' '));
    lines.push(...noteLines.splice(0));
  }

  // Play
  if (board.play.length > 0) {
    const tokens: string[] = [];
    for (const card of board.play) {
      const n = nextNoteNo(card.note);
      const nags = collectNags(card.nags, card.suffix, PLAY_NAG_BY_SUFFIX);
      let token = playToken({ ...card, nags: undefined }, n);
      for (const nag of nags) token += ` $${nag}`;
      if (card.irregular) tokens.push(card.irregular);
      tokens.push(token);
    }
    lines.push(tagLine('Play', board.playStart));
    for (const row of chunk(tokens, 4)) lines.push(row.join(' '));
    lines.push('*');
    lines.push(...noteLines.splice(0));
  }

  return lines.join('\n');
}

/** 将多副牌序列化为完整 PBN 文件文本 */
export function serializePbn(boards: Board[], options?: { eol?: '\n' | '\r\n' }): string {
  if (boards.length === 0) return '';
  const text = boards.map((b) => serializeBoard(b)).join('\n\n') + '\n';
  return options?.eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
}
