import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbCache } from '@/lib/server/db';
import { BUILTIN_SYSTEMS } from '@hayato/bridge-system';
import { hashPassword } from '@/lib/server/passwords';
import { ensurePersonalCollectionsForUser } from '@/lib/server/users';
import {
  canUsePractice, getPracticeAccess, guardPracticeApi, isActiveUser, savePracticeAccess,
} from '@/lib/server/practice/access';
import { getAdminPracticeSettings, updateAdminPracticeSettings } from '@/lib/server/practice/settings';
import {
  PracticeSystemError, createSystemFromBase, deleteSystem, ensureBuiltinSystems, findSystemByKey,
  getSystemDetail, listSystems, updateSystem, validateDefinition,
} from '@/lib/server/practice/systems';
import {
  PracticeSessionError, createSessionRecord, deleteSessionRecord, getSessionRecord,
  listSessionSummaries, patchSessionRecord, saveSessionAsBoard,
} from '@/lib/server/practice/sessions';
import { DEFAULT_ENGINE_CONFIG } from '@hayato/bridge-engine';
import { parseDealPbn } from '@hayato/bridge-core';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;

beforeEach(() => {
  dbFile = path.join(os.tmpdir(), `hayato-practice-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  process.env.DATABASE_PATH = dbFile;
  resetDbCache();
});

afterEach(() => {
  resetDbCache();
  if (originalPath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = originalPath;
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.rmSync(`${dbFile}${suffix}`, { force: true }); } catch { /* ignore */ }
  }
});

function createUser(username: string, status = 'active'): number {
  const db = getDb();
  const res = db.prepare("INSERT INTO users (username, password_hash, role, status, display_name) VALUES (?, ?, 'user', ?, ?)").run(username, hashPassword('Bridge1234'), status, username);
  return Number(res.lastInsertRowid);
}

function setupPersonalCollection(userId: number): void {
  const db = getDb();
  const space = db.prepare('SELECT id FROM spaces ORDER BY id LIMIT 1').get() as { id: number } | undefined;
  if (space) {
    db.prepare('UPDATE spaces SET allow_member_upload = 1 WHERE id = ?').run(space.id);
    db.prepare("INSERT OR IGNORE INTO space_members (space_id, user_id, role, is_primary) VALUES (?, ?, 'owner', 1)").run(space.id, userId);
  }
  ensurePersonalCollectionsForUser(userId);
}

const DEAL_PBN = 'N:KQ4.AJ3.KQ42.Q95 -.-.AJT9875.AKT832 T98.7654.63.J764 AJ76532.KQT982.-.-';

function validCreateBody(systemId: number, version: number) {
  const deal = parseDealPbn(DEAL_PBN).deal;
  return {
    mode: 'no-opponent' as const,
    userSeat: 'S' as const,
    dealer: 'N' as const,
    vulnerability: 'None' as const,
    seed: 'seed-1',
    dealSpec: { dealer: 'N', vulnerability: 'None', seed: 'seed-1' },
    deal,
    ns: { systemId, version, overrides: {} },
    ew: null,
    engineConfig: DEFAULT_ENGINE_CONFIG,
    calls: [] as string[],
    decisions: [] as unknown[],
    contractLabel: null,
    status: 'auction_ended',
  };
}

describe('practice access & settings', () => {
  it('defaults to admins only, then whitelist/all work as configured', () => {
    expect(getPracticeAccess().allow).toBe('admins');
    expect(canUsePractice({ userId: null, isAdmin: false })).toBe(false);
    expect(canUsePractice({ userId: 1, isAdmin: true })).toBe(true);
    const uid = createUser('alice');
    savePracticeAccess({ requireLogin: false, allow: 'whitelist', userIds: [uid] });
    expect(canUsePractice({ userId: uid, isAdmin: false })).toBe(true);
    expect(canUsePractice({ userId: uid + 100, isAdmin: false })).toBe(false);
    expect(canUsePractice({ userId: null, isAdmin: true })).toBe(true);
    savePracticeAccess({ requireLogin: false, allow: 'all', userIds: [] });
    expect(canUsePractice({ userId: null, isAdmin: false })).toBe(true);
  });

  it('admin settings validate users and engine config', () => {
    const uid = createUser('bob');
    const updated = updateAdminPracticeSettings({ requireLogin: true, access: { allow: 'whitelist', userIds: [uid] }, llmEnabled: true });
    expect(updated.access.requireLogin).toBe(true);
    expect(updated.access.allow).toBe('whitelist');
    expect(updated.whitelistUsers.map((u) => u.id)).toEqual([uid]);
    expect(updated.llmEnabled).toBe(true);
    expect(getAdminPracticeSettings().requireLogin).toBe(true);
    expect(() => updateAdminPracticeSettings({ access: { allow: 'whitelist', userIds: [999999] } })).toThrowError(/用户不存在/);
    expect(() => updateAdminPracticeSettings({ engineConfig: { softWeights: { hcpPerPoint: 'x' } } })).toThrowError(/必须是数字/);
    expect(() => updateAdminPracticeSettings({ engineConfig: { nope: {} } })).toThrowError(/未知引擎参数/);
    const cfg = updateAdminPracticeSettings({ engineConfig: { fastPath: { fastThreshold: 0.92 } } });
    expect((cfg.engineConfig as { fastPath: { fastThreshold: number } }).fastPath.fastThreshold).toBe(0.92);
    const reset = updateAdminPracticeSettings({ resetEngineConfig: true });
    expect(reset.engineConfig).toBeNull();
  });
});

describe('bidding systems server', () => {
  it('seeds builtin systems idempotently and lists/fetches them', () => {
    ensureBuiltinSystems();
    ensureBuiltinSystems();
    const admin = { userId: 1, isAdmin: true };
    const list = listSystems(admin, 'public');
    expect(list.items.some((s) => s.slug === 'two-over-one-gf' && s.isBuiltin)).toBe(true);
    const row = findSystemByKey('two-over-one-gf')!;
    expect(row.is_builtin).toBe(1);
    const detail = getSystemDetail('two-over-one-gf', { userId: null, isAdmin: false });
    expect(detail?.definition.id).toBe('two-over-one-gf');
    expect(detail?.canEdit).toBe(false);
    expect(detail?.canCopy).toBe(true);
    const privateRow = getDb().prepare('SELECT * FROM bidding_systems WHERE slug = ?').get('two-over-one-gf') as { version: number };
    expect(privateRow.version).toBe(BUILTIN_SYSTEMS[0]!.version);
  });

  it('copies to a user system, validates edits, bumps versions and soft-deletes', () => {
    ensureBuiltinSystems();
    const uid = createUser('carol');
    const viewer = { userId: uid, isAdmin: false };
    const base = findSystemByKey('two-over-one-gf')!;
    const created = createSystemFromBase(uid, 'two-over-one-gf', '我的 2/1 变体', viewer);
    expect(created.slug).toContain('2-1');
    const row = findSystemByKey(String(created.id))!;
    expect(row.owner_user_id).toBe(uid);
    expect(row.version).toBe(1);
    expect(row.base_system_id).toBe(base.id);
    expect(listSystems(viewer, 'mine').items.map((s) => s.id)).toContain(created.id);

    const doc = JSON.parse(row.definition_json);
    doc.description = '修改后的描述';
    const updated = updateSystem(created.id, viewer, { description: '修改后的描述', definition: doc });
    expect(updated.version).toBe(2);
    const v2 = getDb().prepare('SELECT definition_json FROM bidding_system_versions WHERE system_id = ? AND version = 2').get(created.id) as { definition_json: string };
    expect(v2.definition_json).toContain('修改后的描述');
    // D9/D10/D37：旧页面不能覆盖已保存的规则；管理员仅可改预置或自己的体系。
    expect(() => updateSystem(created.id, viewer, { definition: doc, expectedVersion: 1 })).toThrow(/版本/);
    const moderator = { userId: uid + 123, isAdmin: true };
    expect(getSystemDetail(created.slug, moderator)?.canEdit).toBe(false);
    expect(() => updateSystem(created.id, moderator, { name: 'x' })).toThrow(/只有所有者/);
    expect(getSystemDetail(base.slug, moderator)?.canEdit).toBe(true);

    const badDoc = JSON.parse(row.definition_json);
    badDoc.trees[0].states[0].rules[0].alert = { required: true, text: 'x' };
    delete badDoc.trees[0].states[0].rules[0].call;
    expect(validateDefinition(badDoc).ok).toBe(false);
    expect(() => updateSystem(created.id, viewer, { definition: badDoc })).toThrowError(PracticeSystemError);

    const other = { userId: uid + 999, isAdmin: false };
    expect(() => updateSystem(created.id, other, { name: 'x' })).toThrowError(/只有所有者/);
    expect(() => deleteSystem(created.id, other)).toThrowError(/只有所有者/);
    deleteSystem(created.id, viewer);
    expect(listSystems(viewer, 'mine').items.find((s) => s.id === created.id)).toBeUndefined();
    expect(findSystemByKey(String(created.id))?.is_deleted).toBe(1);
    expect(() => updateSystem(base.id, viewer, { name: 'hack' })).toThrowError(/预置体系只读/);
    // 软删除后历史版本保留
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM bidding_system_versions WHERE system_id = ?').get(created.id)).toMatchObject({ n: 2 });
  });
});

describe('practice sessions server', () => {
  it('creates, lists, patches (immutable fields guarded), deletes', () => {
    ensureBuiltinSystems();
    const uid = createUser('dave');
    const system = getDb().prepare("SELECT id, version FROM bidding_systems WHERE slug = 'two-over-one-gf'").get() as { id: number; version: number };
    const created = createSessionRecord(uid, validCreateBody(system.id, system.version));
    expect(created.id).toBeGreaterThan(0);
    const list = listSessionSummaries(uid);
    expect(list.items).toHaveLength(1);
    const detail = getSessionRecord(uid, created.id)!;
    expect(detail.seed).toBe('seed-1');
    expect(detail.status).toBe('auction_ended');

    expect(() => patchSessionRecord(uid, created.id, { calls: ['1NT'] })).toThrowError(/不可修改/);
    expect(() => patchSessionRecord(uid, created.id, { status: 'played' })).not.toThrow();
    expect(() => patchSessionRecord(uid, created.id, { status: 'auction_ended' })).toThrowError(/只能前进/);
    const patched = patchSessionRecord(uid, created.id, { contractLabel: '3NT', dd: { table: { tricks: { S: { N: 9, E: 0, S: 9, W: 0 } } } }, llm: [{ kind: 'polish' }] });
    expect(patched.status).toBe('played');
    const after = getSessionRecord(uid, created.id)!;
    expect(after.contractLabel).toBe('3NT');
    expect((after.dd as { table: unknown }).table).toBeTruthy();
    expect((after.llm as unknown[]).length).toBe(1);
    expect(() => patchSessionRecord(uid, created.id, { contractLabel: '4S' })).toThrowError(/不可修改/);

    expect(() => createSessionRecord(uid, { ...validCreateBody(system.id, system.version), calls: ['1NT'], decisions: [] })).toThrowError(/长度不一致/);
    expect(() => createSessionRecord(uid, { ...validCreateBody(system.id, system.version), calls: ['9X'] })).toThrowError(/合法叫牌/);
    expect(() => createSessionRecord(uid, { ...validCreateBody(system.id, 99) })).toThrowError(/体系版本不存在/);
    expect(() => createSessionRecord(uid, { ...validCreateBody(system.id, system.version), mode: 'with-opponent', ew: null })).toThrowError(/ew/);

    expect(getSessionRecord(uid + 1, created.id)).toBeNull();
    deleteSessionRecord(uid, created.id);
    expect(getSessionRecord(uid, created.id)).toBeNull();
    expect(() => deleteSessionRecord(uid, created.id)).toThrowError(/记录不存在/);
  });

  it('saves a session as board idempotently with practice tag', () => {
    ensureBuiltinSystems();
    const uid = createUser('erin');
    setupPersonalCollection(uid);
    const system = getDb().prepare("SELECT id, version FROM bidding_systems WHERE slug = 'two-over-one-gf'").get() as { id: number; version: number };
    const created = createSessionRecord(uid, validCreateBody(system.id, system.version));
    patchSessionRecord(uid, created.id, { contractLabel: '3NT', dd: { table: { tricks: { S: { N: 10, E: 0, S: 10, W: 0 }, H: { N: 9, E: 0, S: 9, W: 0 }, D: { N: 9, E: 0, S: 9, W: 0 }, C: { N: 10, E: 0, S: 10, W: 0 }, NT: { N: 9, E: 0, S: 9, W: 0 } } } } });
    const saved = saveSessionAsBoard(uid, created.id);
    expect(saved.alreadySaved).toBe(false);
    const board = getDb().prepare('SELECT * FROM boards WHERE id = ?').get(saved.boardId) as Record<string, unknown>;
    expect(board).toBeTruthy();
    expect(board.pbn).toContain('[Deal "');
    expect(board.pbn).toContain('[Auction "N"]');
    const tag = getDb().prepare("SELECT t.slug FROM board_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.board_id = ?").all(saved.boardId) as Array<{ slug: string }>;
    expect(tag.map((t) => t.slug)).toEqual(['practice']);
    expect(getSessionRecord(uid, created.id)?.savedBoardId).toBe(saved.boardId);
    const again = saveSessionAsBoard(uid, created.id);
    expect(again).toEqual({ boardId: saved.boardId, alreadySaved: true });
    expect(() => saveSessionAsBoard(uid, created.id + 999)).toThrowError(/记录不存在/);
  });
});

describe('practice guard helpers', () => {
  it('isActiveUser only accepts active accounts', () => {
    const pending = createUser('pending-user', 'pending');
    expect(isActiveUser({ id: pending, username: 'pending-user', displayName: '', role: 'user', status: 'pending' } as never)).toBe(false);
    expect(isActiveUser({ status: 'active' } as never)).toBe(true);
    expect(isActiveUser(null)).toBe(false);
    void guardPracticeApi;
    void PracticeSessionError;
  });
});
