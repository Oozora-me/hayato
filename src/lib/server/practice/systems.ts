import { getDb, withTransaction, nowIso } from '@/lib/server/db';
import { BUILTIN_SYSTEMS, normalizeSystemDoc, validateSystem, type SystemDoc } from '@hayato/bridge-system';
import type { Viewer } from '@/lib/server/access';

export interface SystemRow {
  id: number;
  slug: string;
  name: string;
  description: string;
  owner_user_id: number | null;
  is_builtin: number;
  base_system_id: number | null;
  definition_json: string;
  is_public: number;
  is_deleted: number;
  taken_down_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export type DefinitionInput = SystemDoc;

/** 幂等写入预置体系（代码版本 > 库版本时追加新版本；管理员后台改出的同版本内容不被覆盖） */
export function ensureBuiltinSystems(): void {
  const db = getDb();
  for (const doc of BUILTIN_SYSTEMS) {
    const existing = db.prepare('SELECT id, version FROM bidding_systems WHERE slug = ?').get(doc.id) as { id: number; version: number } | undefined;
    const json = JSON.stringify(doc);
    if (!existing) {
      withTransaction((tx) => {
        const res = tx
          .prepare(
            `INSERT INTO bidding_systems (slug, name, description, owner_user_id, is_builtin, definition_json, is_public, version, created_at, updated_at)
             VALUES (?, ?, ?, NULL, 1, ?, 1, ?, ?, ?)`,
          )
          .run(doc.id, doc.name, doc.description ?? '', json, doc.version, nowIso(), nowIso());
        const id = Number(res.lastInsertRowid);
        tx.prepare('INSERT OR IGNORE INTO bidding_system_versions (system_id, version, definition_json) VALUES (?, ?, ?)').run(id, doc.version, json);
      });
    } else if (doc.version > existing.version) {
      withTransaction((tx) => {
        tx.prepare('UPDATE bidding_systems SET name = ?, description = ?, definition_json = ?, version = ?, updated_at = ? WHERE id = ?')
          .run(doc.name, doc.description ?? '', json, doc.version, nowIso(), existing.id);
        tx.prepare('INSERT OR IGNORE INTO bidding_system_versions (system_id, version, definition_json) VALUES (?, ?, ?)').run(existing.id, doc.version, json);
      });
    }
  }
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const ascii = base.replace(/[\u4e00-\u9fa5]+/g, '').replace(/^-+|-+$/g, '');
  return (ascii || base || 'system').slice(0, 40) || 'system';
}

function uniqueSlug(base: string, excludeId?: number): string {
  const db = getDb();
  let candidate = base;
  let n = 1;
  for (;;) {
    const row = db.prepare('SELECT id FROM bidding_systems WHERE slug = ?').get(candidate) as { id: number } | undefined;
    if (!row || (excludeId !== undefined && row.id === excludeId)) return candidate;
    n += 1;
    candidate = `${base}-${n}`;
  }
}

export function parseDefinition(json: string): SystemDoc {
  return normalizeSystemDoc(JSON.parse(json));
}

export function validateDefinition(input: unknown): { ok: true; doc: SystemDoc } | { ok: false; errors: string[] } {
  try {
    const doc = normalizeSystemDoc(input);
    const report = validateSystem(doc);
    if (!report.ok) return { ok: false, errors: report.errors.map((e) => `${e.path || 'system'}: ${e.message}`) };
    return { ok: true, doc };
  } catch (error) {
    return { ok: false, errors: [error instanceof Error ? error.message : String(error)] };
  }
}

export interface SystemSummary {
  id: number;
  slug: string;
  name: string;
  description: string;
  isBuiltin: boolean;
  isPublic: boolean;
  version: number;
  ownerUserId: number | null;
  updatedAt: string;
  stateCount: number;
  ruleCount: number;
  conventionCount: number;
}

function statsOf(definitionJson: string): { stateCount: number; ruleCount: number; conventionCount: number } {
  try {
    const doc = JSON.parse(definitionJson) as SystemDoc;
    const states = [
      ...(doc.trees ?? []).flatMap((t) => t.states ?? []),
      ...Object.values(doc.sharedTrees ?? {}).flatMap((t) => t.states ?? []),
    ];
    return {
      stateCount: states.length,
      ruleCount: states.reduce((n, s) => n + (s.rules?.length ?? 0), 0),
      conventionCount: Object.values(doc.conventions ?? {}).filter((c) => c.enabled).length,
    };
  } catch {
    return { stateCount: 0, ruleCount: 0, conventionCount: 0 };
  }
}

function toSummary(row: SystemRow): SystemSummary {
  const stats = statsOf(row.definition_json);
  return {
    id: row.id, slug: row.slug, name: row.name, description: row.description,
    isBuiltin: Boolean(row.is_builtin), isPublic: Boolean(row.is_public), version: row.version,
    ownerUserId: row.owner_user_id, updatedAt: row.updated_at, ...stats,
  };
}

export function canViewSystem(row: SystemRow, viewer: Viewer): boolean {
  if (row.is_deleted) return Boolean(viewer.isAdmin);
  if (row.is_builtin || row.is_public) return true;
  if (viewer.isAdmin) return true;
  return viewer.userId !== null && row.owner_user_id === viewer.userId;
}

export function canEditSystem(row: SystemRow, viewer: Viewer): boolean {
  if (row.is_deleted) return false;
  if (row.is_builtin) return Boolean(viewer.isAdmin);
  return viewer.userId !== null && row.owner_user_id === viewer.userId;
}

export function listSystems(viewer: Viewer, scope: 'public' | 'mine'): { items: SystemSummary[] } {
  ensureBuiltinSystems();
  const db = getDb();
  if (scope === 'mine') {
    if (viewer.userId === null) return { items: [] };
    const rows = db
      .prepare('SELECT * FROM bidding_systems WHERE owner_user_id = ? AND is_deleted = 0 ORDER BY updated_at DESC, id DESC')
      .all(viewer.userId) as unknown as SystemRow[];
    return { items: rows.map(toSummary) };
  }
  const rows = db
    .prepare('SELECT * FROM bidding_systems WHERE is_deleted = 0 AND (is_builtin = 1 OR is_public = 1) ORDER BY is_builtin DESC, updated_at DESC, id ASC')
    .all() as unknown as SystemRow[];
  return { items: rows.map(toSummary) };
}

export function findSystemByKey(key: string): SystemRow | undefined {
  ensureBuiltinSystems();
  const db = getDb();
  const asId = /^\d+$/.test(key) ? Number(key) : null;
  if (asId !== null) {
    const byId = db.prepare('SELECT * FROM bidding_systems WHERE id = ?').get(asId) as SystemRow | undefined;
    if (byId) return byId;
  }
  return db.prepare('SELECT * FROM bidding_systems WHERE slug = ?').get(key) as SystemRow | undefined;
}

export function getSystemVersionJson(systemId: number, version: number): string | null {
  const row = getDb().prepare('SELECT definition_json FROM bidding_system_versions WHERE system_id = ? AND version = ?').get(systemId, version) as { definition_json: string } | undefined;
  return row?.definition_json ?? null;
}

export interface SystemDetail extends SystemSummary {
  definition: SystemDoc;
  canEdit: boolean;
  canCopy: boolean;
}

export function getSystemDetail(key: string, viewer: Viewer): SystemDetail | null {
  const row = findSystemByKey(key);
  if (!row || !canViewSystem(row, viewer)) return null;
  return {
    ...toSummary(row),
    definition: parseDefinition(row.definition_json),
    canEdit: canEditSystem(row, viewer),
    canCopy: !row.is_deleted,
  };
}

export class PracticeSystemError extends Error {
  code: string;
  status: number;
  issues?: string[];
  constructor(code: string, message: string, status = 400, issues?: string[]) {
    super(message);
    this.code = code;
    this.status = status;
    this.issues = issues;
  }
}

export function createSystemFromBase(userId: number, baseKey: string, name: string, viewer: Viewer): { id: number; slug: string } {
  ensureBuiltinSystems();
  const base = findSystemByKey(baseKey);
  if (!base || !canViewSystem(base, viewer) || base.is_deleted) throw new PracticeSystemError('NOT_FOUND', '来源体系不存在', 404);
  const doc = parseDefinition(base.definition_json);
  const newDoc: SystemDoc = {
    ...doc,
    id: '',
    name,
    version: 1,
    description: doc.description ?? '',
  };
  const slug = uniqueSlug(slugify(name));
  newDoc.id = slug;
  const json = JSON.stringify(newDoc);
  return withTransaction((tx) => {
    const res = tx
      .prepare(
        `INSERT INTO bidding_systems (slug, name, description, owner_user_id, is_builtin, base_system_id, definition_json, is_public, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, 0, 1, ?, ?)`,
      )
      .run(slug, name, newDoc.description ?? '', userId, base.id, json, nowIso(), nowIso());
    const id = Number(res.lastInsertRowid);
    tx.prepare('INSERT INTO bidding_system_versions (system_id, version, definition_json, created_by) VALUES (?, 1, ?, ?)').run(id, json, userId);
    return { id, slug };
  });
}

export function updateSystem(
  systemId: number,
  viewer: Viewer,
  patch: { name?: string; description?: string; definition?: unknown; isPublic?: boolean; expectedVersion?: number },
): { ok: true; version: number } {
  const db = getDb();
  const row = db.prepare('SELECT * FROM bidding_systems WHERE id = ?').get(systemId) as SystemRow | undefined;
  if (!row || row.is_deleted) throw new PracticeSystemError('NOT_FOUND', '体系不存在', 404);
  if (!canEditSystem(row, viewer)) {
    if (row.is_builtin) throw new PracticeSystemError('BUILTIN_READONLY', '预置体系只读（仅管理员可编辑）', 403);
    throw new PracticeSystemError('FORBIDDEN', '只有所有者可以编辑该体系', 403);
  }
  if (patch.expectedVersion !== undefined && patch.expectedVersion !== row.version) {
    throw new PracticeSystemError('VERSION_CONFLICT', '体系版本已更新，请刷新并核对改动后重试', 409);
  }
  let version = row.version;
  let definitionJson = row.definition_json;
  if (patch.definition !== undefined) {
    const result = validateDefinition(patch.definition);
    if (!result.ok) throw new PracticeSystemError('SYSTEM_INVALID', '体系校验未通过', 422, result.errors);
    const doc: SystemDoc = { ...result.doc, id: row.slug, name: patch.name ?? row.name, description: patch.description ?? row.description, version: row.version + 1 };
    definitionJson = JSON.stringify(doc);
    version = row.version + 1;
  }
  const name = patch.name !== undefined ? patch.name : row.name;
  const description = patch.description !== undefined ? patch.description : row.description;
  const isPublic = row.is_builtin ? 1 : patch.isPublic !== undefined ? (patch.isPublic ? 1 : 0) : row.is_public;
  withTransaction((tx) => {
    tx.prepare('UPDATE bidding_systems SET name = ?, description = ?, definition_json = ?, is_public = ?, version = ?, updated_at = ? WHERE id = ?')
      .run(name, description, definitionJson, isPublic, version, nowIso(), systemId);
    if (patch.definition !== undefined) {
      tx.prepare('INSERT INTO bidding_system_versions (system_id, version, definition_json, created_by) VALUES (?, ?, ?, ?)')
        .run(systemId, version, definitionJson, viewer.userId);
    }
  });
  return { ok: true, version };
}

export function deleteSystem(systemId: number, viewer: Viewer): void {
  const row = getDb().prepare('SELECT * FROM bidding_systems WHERE id = ?').get(systemId) as SystemRow | undefined;
  if (!row || row.is_deleted) throw new PracticeSystemError('NOT_FOUND', '体系不存在', 404);
  if (row.is_builtin) throw new PracticeSystemError('BUILTIN_READONLY', '预置体系不可删除', 403);
  if (!canEditSystem(row, viewer)) {
    throw new PracticeSystemError('FORBIDDEN', '只有所有者可以删除该体系', 403);
  }
  const newSlug = `${row.slug}-deleted-${row.id}`;
  getDb().prepare('UPDATE bidding_systems SET is_deleted = 1, is_public = 0, slug = ?, updated_at = ? WHERE id = ?').run(newSlug, nowIso(), row.id);
}

export function takedownSystem(systemId: number): void {
  const row = getDb().prepare('SELECT * FROM bidding_systems WHERE id = ?').get(systemId) as SystemRow | undefined;
  if (!row || row.is_deleted) throw new PracticeSystemError('NOT_FOUND', '体系不存在', 404);
  if (row.is_builtin) throw new PracticeSystemError('BUILTIN_NOT_TAKEDOWN', '预置体系不可下架', 400);
  getDb().prepare('UPDATE bidding_systems SET is_public = 0, taken_down_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), systemId);
}
