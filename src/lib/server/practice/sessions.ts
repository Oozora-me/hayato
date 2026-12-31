import { getDb, withTransaction, nowIso } from '@/lib/server/db';
import { ensurePersonalCollectionsForUser } from '@/lib/server/users';
import {
  deriveContract, dealToPbn, isLegalAuction, nextSeat, scoreContract, validateDeal,
  type Call, type Deal, type Seat, type Vulnerability,
} from '@hayato/bridge-core';
import { validateDealSpec } from '@hayato/bridge-deal';
import type { EngineConfig } from '@hayato/bridge-engine';
import type { SystemOverrides } from '@hayato/bridge-system';

export class PracticeSessionError extends Error {
  code: string;
  status: number;
  details?: unknown;
  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const VALID_SEATS = new Set(['N', 'E', 'S', 'W']);
const VALID_VUL = new Set(['None', 'NS', 'EW', 'All']);
const VALID_MODES = new Set(['no-opponent', 'with-opponent']);
const VALID_STATUS = ['auction_ended', 'reviewed', 'played'] as const;
const MAX_LLM_BYTES = 64 * 1024;

interface SessionRow {
  id: number;
  user_id: number;
  mode: string;
  user_seat: Seat;
  dealer: Seat;
  vulnerability: Vulnerability;
  seed: string;
  deal_spec_json: string;
  deal_json: string;
  ns_system_id: number;
  ns_system_version: number;
  ns_overrides_json: string;
  ew_system_id: number | null;
  ew_system_version: number | null;
  ew_overrides_json: string;
  engine_config_json: string;
  status: string;
  calls_json: string;
  decisions_json: string;
  contract_label: string | null;
  dd_json: string | null;
  play_json: string | null;
  llm_json: string | null;
  saved_board_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface CreateSessionInput {
  mode: 'no-opponent' | 'with-opponent';
  userSeat: Seat;
  dealer: Seat;
  vulnerability: Vulnerability;
  seed: string;
  dealSpec: unknown;
  deal: Deal;
  ns: { systemId: number; version: number; overrides?: SystemOverrides };
  ew: { systemId: number; version: number; overrides?: SystemOverrides } | null;
  engineConfig: EngineConfig;
  calls: Call[];
  decisions: unknown[];
  contractLabel?: string | null;
  status?: string;
  dd?: unknown;
  llm?: unknown[];
}

function bad(message: string, details?: unknown): never {
  throw new PracticeSessionError('VALIDATION_FAILED', message, 400, details);
}

function parseJsonField<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function assertSystemVersion(systemId: number, version: number): void {
  const row = getDb().prepare('SELECT 1 AS ok FROM bidding_system_versions WHERE system_id = ? AND version = ?').get(systemId, version);
  if (!row) bad(`引用的体系版本不存在：systemId=${systemId}, version=${version}`);
}

export function createSessionRecord(userId: number, input: unknown): { id: number } {
  const body = input as Partial<CreateSessionInput>;
  if (!body || typeof body !== 'object') bad('请求体必须是对象');
  if (!VALID_MODES.has(body.mode as string)) bad('mode 必须是 no-opponent 或 with-opponent');
  if (!VALID_SEATS.has(body.userSeat as string)) bad('userSeat 非法');
  if (!VALID_SEATS.has(body.dealer as string)) bad('dealer 非法');
  if (!VALID_VUL.has(body.vulnerability as string)) bad('vulnerability 非法');
  if (typeof body.seed !== 'string' || body.seed.length === 0 || body.seed.length > 128) bad('seed 非法');
  if (!body.deal || typeof body.deal !== 'object') bad('deal 缺失');
  const dealIssues = validateDeal(body.deal as Deal);
  if (dealIssues.length > 0) bad(`deal 非法：${dealIssues[0]}`, dealIssues);
  if (!Array.isArray(body.calls)) bad('calls 必须是数组');
  const calls = body.calls as Call[];
  if (!isLegalAuction(calls, body.dealer as Seat)) bad('calls 不是合法叫牌序列');
  if (!Array.isArray(body.decisions)) bad('decisions 必须是数组');
  if (body.decisions.length !== calls.length) bad('decisions 与 calls 长度不一致');
  (body.decisions as Array<Record<string, unknown>>).forEach((d, i) => {
    if (!d || typeof d !== 'object') bad(`decisions[${i}] 必须是对象`);
    if (d.seat !== nextSeat(body.dealer as Seat, i)) bad(`decisions[${i}].seat 与轮次不符`);
    if (d.call !== calls[i]) bad(`decisions[${i}].call 与 calls 不符`);
  });
  if (!body.ns || typeof body.ns !== 'object' || !Number.isInteger(body.ns.systemId) || !Number.isInteger(body.ns.version)) bad('ns 体系引用缺失');
  assertSystemVersion(body.ns!.systemId, body.ns!.version);
  if (body.mode === 'with-opponent') {
    if (!body.ew || !Number.isInteger(body.ew.systemId) || !Number.isInteger(body.ew.version)) bad('有敌手模式必须提供 ew 体系引用');
    assertSystemVersion(body.ew!.systemId, body.ew!.version);
  } else if (body.ew) {
    bad('无对手模式不应提供 ew');
  }
  if (!body.engineConfig || typeof body.engineConfig !== 'object') bad('engineConfig 缺失');
  try {
    const normalizedSpec = validateDealSpec(body.dealSpec);
    if (normalizedSpec.dealer !== body.dealer || normalizedSpec.vulnerability !== body.vulnerability) bad('dealSpec 与 dealer/vulnerability 不一致');
  } catch (error) {
    bad(`dealSpec 非法：${error instanceof Error ? error.message : String(error)}`);
  }
  if (body.status !== undefined && !VALID_STATUS.includes(body.status as (typeof VALID_STATUS)[number])) bad('status 非法');

  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) AS n FROM practice_sessions WHERE user_id = ?').get(userId) as { n: number }).n;
  if (count >= 2000) throw new PracticeSessionError('SESSION_LIMIT', '练习记录已达上限（2000 条），请先清理旧记录', 409);

  const res = db
    .prepare(
      `INSERT INTO practice_sessions (
        user_id, mode, user_seat, dealer, vulnerability, seed, deal_spec_json, deal_json,
        ns_system_id, ns_system_version, ns_overrides_json, ew_system_id, ew_system_version, ew_overrides_json,
        engine_config_json, status, calls_json, decisions_json, contract_label, dd_json, llm_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      userId, body.mode!, body.userSeat!, body.dealer!, body.vulnerability!, body.seed,
      JSON.stringify(body.dealSpec), JSON.stringify(body.deal),
      body.ns!.systemId, body.ns!.version, JSON.stringify(body.ns!.overrides ?? {}),
      body.ew?.systemId ?? null, body.ew?.version ?? null, JSON.stringify(body.ew?.overrides ?? {}),
      JSON.stringify(body.engineConfig), body.status ?? 'auction_ended',
      JSON.stringify(calls), JSON.stringify(body.decisions), body.contractLabel ?? null,
      body.dd ? JSON.stringify(body.dd) : null, body.llm ? JSON.stringify(body.llm) : null, nowIso(), nowIso(),
    );
  return { id: Number(res.lastInsertRowid) };
}

export function listSessionSummaries(userId: number, opts?: { limit?: number; cursor?: string | null }): { items: unknown[]; nextCursor: string | null } {
  const limit = Math.max(1, Math.min(100, opts?.limit ?? 20));
  const db = getDb();
  let cursorRow: SessionRow | undefined;
  if (opts?.cursor) {
    const c = Number(opts.cursor);
    if (Number.isInteger(c)) cursorRow = db.prepare('SELECT * FROM practice_sessions WHERE id = ? AND user_id = ?').get(c, userId) as SessionRow | undefined;
  }
  const rows = cursorRow
    ? (db.prepare('SELECT * FROM practice_sessions WHERE user_id = ? AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?').all(userId, cursorRow.created_at, cursorRow.created_at, cursorRow.id, limit + 1) as unknown as SessionRow[])
    : (db.prepare('SELECT * FROM practice_sessions WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?').all(userId, limit + 1) as unknown as SessionRow[]);
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const items = page.map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    mode: r.mode,
    userSeat: r.user_seat,
    contractLabel: r.contract_label,
    status: r.status,
    hasDd: Boolean(r.dd_json),
    savedBoardId: r.saved_board_id,
    dealPreview: dealToPbn(parseJsonField<Deal>(r.deal_json, {} as Deal)),
  }));
  return { items, nextCursor: hasMore ? String(page[page.length - 1]!.id) : null };
}

export function getSessionRecord(userId: number, id: number): Record<string, unknown> | null {
  const row = getDb().prepare('SELECT * FROM practice_sessions WHERE id = ? AND user_id = ?').get(id, userId) as SessionRow | undefined;
  if (!row) return null;
  return {
    id: row.id,
    mode: row.mode,
    userSeat: row.user_seat,
    dealer: row.dealer,
    vulnerability: row.vulnerability,
    seed: row.seed,
    dealSpec: parseJsonField(row.deal_spec_json, null),
    deal: parseJsonField(row.deal_json, null),
    ns: { systemId: row.ns_system_id, version: row.ns_system_version, overrides: parseJsonField(row.ns_overrides_json, {}) },
    ew: row.ew_system_id !== null ? { systemId: row.ew_system_id, version: row.ew_system_version, overrides: parseJsonField(row.ew_overrides_json, {}) } : null,
    engineConfig: parseJsonField(row.engine_config_json, null),
    status: row.status,
    calls: parseJsonField(row.calls_json, []),
    decisions: parseJsonField(row.decisions_json, []),
    contractLabel: row.contract_label,
    dd: parseJsonField(row.dd_json, null),
    play: parseJsonField(row.play_json, null),
    llm: parseJsonField(row.llm_json, null),
    savedBoardId: row.saved_board_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function patchSessionRecord(userId: number, id: number, input: unknown): { ok: true; status: string } {
  const patch = input as Record<string, unknown>;
  if (!patch || typeof patch !== 'object') bad('请求体必须是对象');
  const immutable = ['deal', 'calls', 'decisions', 'seed', 'mode', 'userSeat', 'ns', 'ew', 'engineConfig', 'dealSpec', 'dealer', 'vulnerability'];
  for (const key of immutable) {
    if (key in patch) throw new PracticeSessionError('IMMUTABLE_FIELD', `字段 ${key} 不可修改`, 400);
  }
  const db = getDb();
  const row = db.prepare('SELECT * FROM practice_sessions WHERE id = ? AND user_id = ?').get(id, userId) as SessionRow | undefined;
  if (!row) throw new PracticeSessionError('NOT_FOUND', '记录不存在', 404);
  let status = row.status;
  let contractLabel = row.contract_label;
  let ddJson = row.dd_json;
  let llmJson = row.llm_json;
  let playJson = row.play_json;

  if (patch.status !== undefined) {
    if (!VALID_STATUS.includes(patch.status as (typeof VALID_STATUS)[number])) bad('status 非法');
    const from = VALID_STATUS.indexOf(status as (typeof VALID_STATUS)[number]);
    const to = VALID_STATUS.indexOf(patch.status as (typeof VALID_STATUS)[number]);
    if (to < from) bad('status 只能前进，不能回退');
    status = patch.status as string;
  }
  if (patch.contractLabel !== undefined && patch.contractLabel !== null) {
    if (typeof patch.contractLabel !== 'string' || patch.contractLabel.length > 20) bad('contractLabel 非法');
    if (contractLabel !== null && contractLabel !== patch.contractLabel) bad('contractLabel 已存在且不可修改');
    contractLabel = patch.contractLabel as string;
  }
  if (patch.dd !== undefined && patch.dd !== null) {
    const dd = patch.dd as { table?: { tricks?: Record<string, Record<string, number>> } };
    if (!dd || typeof dd !== 'object' || !dd.table || typeof dd.table.tricks !== 'object') bad('dd 结构非法');
    ddJson = JSON.stringify({ table: dd.table, viewedAt: nowIso() });
    if (status === 'auction_ended') status = 'reviewed';
  }
  if (patch.play !== undefined && patch.play !== null) {
    if (typeof patch.play !== 'object') bad('play 结构非法');
    playJson = JSON.stringify(patch.play);
    if (status !== 'played') {
      if (VALID_STATUS.indexOf(status as (typeof VALID_STATUS)[number]) > VALID_STATUS.indexOf('played')) bad('status 非法');
      status = 'played';
    }
  }
  if (patch.llm !== undefined && patch.llm !== null) {
    const incoming = Array.isArray(patch.llm) ? patch.llm : [patch.llm];
    const existing = parseJsonField<unknown[]>(llmJson, []);
    const merged = [...existing, ...incoming];
    const nextJson = JSON.stringify(merged);
    if (Buffer.byteLength(nextJson, 'utf8') > MAX_LLM_BYTES) throw new PracticeSessionError('PAYLOAD_TOO_LARGE', 'llm 记录超过 64KB', 413);
    llmJson = nextJson;
  }
  db.prepare('UPDATE practice_sessions SET status = ?, contract_label = ?, dd_json = ?, llm_json = ?, play_json = ?, updated_at = ? WHERE id = ?')
    .run(status, contractLabel, ddJson, llmJson, playJson, nowIso(), id);
  return { ok: true, status };
}

export function deleteSessionRecord(userId: number, id: number): void {
  const res = getDb().prepare('DELETE FROM practice_sessions WHERE id = ? AND user_id = ?').run(id, userId);
  if (Number(res.changes) === 0) throw new PracticeSessionError('NOT_FOUND', '记录不存在', 404);
}

function toPbnAuctionToken(call: Call): string {
  return call === 'P' ? 'Pass' : call;
}

function contractTag(contract: { level: number; denom: string; doubled: 0 | 1 | 2 }): string {
  return `${contract.level}${contract.denom}${contract.doubled === 1 ? 'X' : contract.doubled === 2 ? 'XX' : ''}`;
}

/** 保存为牌局：写入主空间个人牌集 + 「练习场」标签；幂等 */
export function saveSessionAsBoard(userId: number, sessionId: number): { boardId: number; alreadySaved: boolean } {
  const db = getDb();
  const row = db.prepare('SELECT * FROM practice_sessions WHERE id = ? AND user_id = ?').get(sessionId, userId) as SessionRow | undefined;
  if (!row) throw new PracticeSessionError('NOT_FOUND', '记录不存在', 404);
  if (row.saved_board_id !== null) {
    const existing = db.prepare('SELECT id FROM boards WHERE id = ?').get(row.saved_board_id);
    if (existing) return { boardId: row.saved_board_id, alreadySaved: true };
  }
  ensurePersonalCollectionsForUser(userId);
  const personal = db
    .prepare(
      `SELECT c.id AS id FROM collections c
       LEFT JOIN space_members m ON m.space_id = c.space_id AND m.user_id = ?
       WHERE c.owner_user_id = ? AND c.is_personal = 1
       ORDER BY COALESCE(m.is_primary, 0) DESC, c.id ASC LIMIT 1`,
    )
    .get(userId, userId) as { id: number } | undefined;
  if (!personal) throw new PracticeSessionError('NO_PERSONAL_COLLECTION', '没有可用的个人牌集，请联系管理员', 409);

  const deal = parseJsonField<Deal>(row.deal_json, {} as Deal);
  const calls = parseJsonField<Call[]>(row.calls_json, []);
  const session = getSessionRecord(userId, sessionId)!;
  const finalContract = deriveContract(calls, row.dealer);
  const contract = finalContract ?? null;
  const dd = parseJsonField<{ table?: { tricks?: Record<string, Record<string, number>> } } | null>(row.dd_json, null);
  let result: number | null = null;
  let nsScore: number | null = null;
  if (contract && dd?.table?.tricks) {
    const tricks = dd.table.tricks[contract.denom]?.[contract.declarer];
    if (typeof tricks === 'number') {
      result = tricks;
      const scored = scoreContract({ contract, tricks, vulnerability: row.vulnerability });
      nsScore = scored.nsScore;
    }
  }
  const dealPbn = dealToPbn(deal);
  const auctionTokens = calls.map(toPbnAuctionToken).join(' ');
  const pbn = [
    '[Event "Hayato Practice"]',
    '[Site "Hayato · 练习场"]',
    `[Date "${nowIso().slice(0, 10).replace(/-/g, '.')}"]`,
    '[Board "1"]',
    `[Dealer "${row.dealer}"]`,
    `[Vulnerable "${row.vulnerability}"]`,
    `[Deal "${dealPbn}"]`,
    ...(contract ? [`[Contract "${contractTag(contract)}"]`, `[Declarer "${contract.declarer}"]`] : []),
    `[Auction "${row.dealer}"]`,
    auctionTokens,
  ].join('\n');

  return withTransaction((tx) => {
    const maxNo = (tx.prepare('SELECT COALESCE(MAX(board_no), 0) AS m FROM boards WHERE collection_id = ?').get(personal.id) as { m: number }).m;
    const res = tx
      .prepare(
        `INSERT INTO boards (collection_id, round_id, board_no, room, table_no, contract, declarer, result, ns_score, scoring, dealer, vulnerable, ns_names, ew_names, has_play, pbn, tags_json, created_at, updated_at)
         VALUES (?, NULL, ?, '', '', ?, ?, ?, ?, '', ?, ?, '', '', 0, ?, '{}', ?, ?)`,
      )
      .run(
        personal.id, maxNo + 1,
        contract ? contractTag(contract) : '',
        contract ? contract.declarer : '',
        result, nsScore,
        row.dealer, row.vulnerability, pbn, nowIso(), nowIso(),
      );
    const boardId = Number(res.lastInsertRowid);
    let tag = tx.prepare("SELECT id FROM tags WHERE slug = 'practice'").get() as { id: number } | undefined;
    if (!tag) {
      const ins = tx.prepare("INSERT INTO tags (slug, name, category, description, sort_order) VALUES ('practice', '练习场', '练习', '练习场保存的牌局（自动打标）', 100)").run();
      tag = { id: Number(ins.lastInsertRowid) };
    }
    tx.prepare("INSERT OR IGNORE INTO board_tags (board_id, tag_id, source, created_by) VALUES (?, ?, 'manual', ?)").run(boardId, tag.id, userId);
    tx.prepare('UPDATE practice_sessions SET saved_board_id = ?, updated_at = ? WHERE id = ?').run(boardId, nowIso(), sessionId);
    void session;
    return { boardId, alreadySaved: false };
  });
}
