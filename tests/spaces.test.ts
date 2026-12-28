import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbCache } from '@/lib/server/db';
import { runMigrations } from '@/lib/server/migrations';
import { createCollection, ensureUploadCollection } from '@/lib/server/importer';
import { getSpaceBySlug, listCollections, listPersonalCollectionsForUser, listSpaces } from '@/lib/server/queries';
import {
  addOrUpdateSpaceMember,
  adminUpdateUser,
  createSpace,
  deleteSpace,
  listAdminSpaces,
  listUserMemberships,
  registerUser,
} from '@/lib/server/users';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;

beforeEach(() => {
  dbFile = path.join(os.tmpdir(), `hayato-spaces-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  process.env.DATABASE_PATH = dbFile;
  resetDbCache();
});

afterEach(() => {
  resetDbCache();
  if (originalPath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = originalPath;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${dbFile}${suffix}`, { force: true });
    } catch {
      /* ignore */
    }
  }
});

describe('spaces: 空间与牌集归属', () => {
  it('初始化自动内置三个公开空间：专业赛事空间、Oozora空间、合工之家空间', () => {
    const spaces = listSpaces();
    expect(spaces.map((s) => s.slug)).toEqual(['pro-events', 'oozora', 'hegong']);
    expect(spaces.map((s) => s.title)).toEqual(['专业赛事空间', 'Oozora空间', '合工之家空间']);
    expect(spaces.every((s) => s.isPublic)).toBe(true);
    expect(getSpaceBySlug('oozora')?.title).toBe('Oozora空间');
    expect(getSpaceBySlug('hegong')?.subtitle).toBe('合肥工人文化宫桥牌活动');
    expect(getSpaceBySlug('hegong')?.description).toContain('合肥工人文化宫');
    expect(getSpaceBySlug('nope')).toBeNull();
  });

  it('新建牌集自动归属：默认/牌友上传归 Oozora空间，赛事归专业赛事空间，也可显式指定', () => {
    const uploadsId = ensureUploadCollection();
    const pro = getSpaceBySlug('pro-events')!;
    const oozora = getSpaceBySlug('oozora')!;
    const hegong = getSpaceBySlug('hegong')!;

    createCollection({ title: 'USBC 测试', slug: 'usbc-test', kind: 'event', isPublic: true });
    createCollection({ title: '合工练习', slug: 'hg-practice', kind: 'event', isPublic: true, spaceId: hegong.id });

    const all = listCollections({ includePrivate: true });
    expect(all.find((c) => c.id === uploadsId)?.spaceSlug).toBe('oozora');
    expect(all.find((c) => c.slug === 'usbc-test')?.spaceId).toBe(pro.id);
    expect(all.find((c) => c.slug === 'hg-practice')?.spaceId).toBe(hegong.id);
    expect(listCollections({ spaceId: hegong.id }).map((c) => c.slug)).toEqual(['hg-practice']);
    expect(listCollections({ spaceId: oozora.id }).map((c) => c.slug)).toEqual(['uploads']);
  });

  it('旧库（仅应用 v0 初始表结构）升级时自动补齐内置空间与牌集归属', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hayato-v0-schema-'));
    try {
      fs.copyFileSync(path.join(process.cwd(), 'db', 'migrations', 'v0_01_schema.sql'), path.join(tmpDir, 'v0_01_schema.sql'));
      const raw = new DatabaseSync(dbFile);
      raw.exec('PRAGMA foreign_keys = ON;');
      runMigrations(raw, tmpDir);
      // 模拟升级前的旧牌集：没有空间归属
      raw.exec(`INSERT INTO collections (slug, title, kind, category, is_public) VALUES
        ('jingkai-old','经开旧牌局','event','线下牌局',1),
        ('uploads-old','牌友旧上传','set','个人牌集',1),
        ('legacy-event','旧赛事','event','经典赛事',1)`);
      raw.close();
      resetDbCache();
      const fresh = getDb(); // 应用剩余迁移：v0_02 补空间/归属，v1_01 用户体系
      const rows = fresh.prepare('SELECT c.slug, s.slug AS space FROM collections c LEFT JOIN spaces s ON s.id = c.space_id ORDER BY c.slug').all() as { slug: string; space: string | null }[];
      const map = Object.fromEntries(rows.map((r) => [r.slug, r.space]));
      expect(map['jingkai-old']).toBe('hegong');
      expect(map['uploads-old']).toBe('oozora');
      expect(map['legacy-event']).toBe('pro-events');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('后台新建空间：校验名称/URL 标识/唯一性与字段，列表与公开空间页可见', () => {
    const created = createSpace({
      title: '青年牌友空间',
      slug: 'youth-club',
      subtitle: '周五练习赛',
      description: '测试空间描述',
      isPublic: true,
      allowRegister: false,
      allowMemberUpload: false,
    });
    expect(created).toMatchObject({
      slug: 'youth-club',
      title: '青年牌友空间',
      subtitle: '周五练习赛',
      description: '测试空间描述',
      isPublic: true,
      allowRegister: false,
      allowMemberUpload: false,
    });
    expect(created.members).toEqual([]);
    expect(created.collections).toEqual([]);
    expect(created.sortOrder).toBeGreaterThan(getSpaceBySlug('hegong')!.sortOrder);
    expect(listSpaces().map((s) => s.slug)).toContain('youth-club');
    expect(listAdminSpaces().some((s) => s.slug === 'youth-club')).toBe(true);

    expect(() => createSpace({ title: '  ', slug: 'a-space' })).toThrow('空间名称不能为空');
    expect(() => createSpace({ title: '重复标识', slug: 'youth-club' })).toThrow('已被其他空间使用');
    expect(() => createSpace({ title: '大写标识', slug: 'Bad Slug' })).toThrow('URL 标识');
    expect(() => createSpace({ title: '太短标识', slug: 'a' })).toThrow('2-40');
    expect(() => createSpace({ title: '过长副标题', slug: 'long-sub', subtitle: 'x'.repeat(81) })).toThrow('副标题');

    // 大写会被规范为小写
    const lower = createSpace({ title: '规范化标识', slug: 'Club-2027' });
    expect(lower.slug).toBe('club-2027');

    // 私密空间不出现在公开列表，但管理员/后台可见
    createSpace({ title: '私密空间', slug: 'secret-room', isPublic: false });
    expect(listSpaces().map((s) => s.slug)).not.toContain('secret-room');
    expect(listSpaces({ includePrivate: true }).map((s) => s.slug)).toContain('secret-room');
  });

  it('后台删除空间：内置空间、有牌集/有牌局的个人牌集、成员主空间受保护；空空间清理成员与空个人牌集', () => {
    const pro = getSpaceBySlug('pro-events')!;
    expect(() => deleteSpace(pro.id)).toThrow('内置空间不能删除');

    const temp = createSpace({ title: '临时空间', slug: 'temp-space' });
    createCollection({ title: '普通牌集', slug: 'temp-col', spaceId: temp.id });
    expect(() => deleteSpace(temp.id)).toThrow('还有 1 个牌集');
    expect(getSpaceBySlug('temp-space')).not.toBeNull();

    // 有成员、个人牌集的开放空间
    const open = createSpace({
      title: '开放空间',
      slug: 'open-space',
      allowRegister: true,
      allowMemberUpload: true,
    });
    const student = registerUser({
      username: 'student1',
      phone: '13900000123',
      password: 'Bridge1234',
      displayName: '同学1',
      spaceId: open.id,
    });
    adminUpdateUser(student.id, 'approve');
    const hegong = getSpaceBySlug('hegong')!;
    addOrUpdateSpaceMember(hegong.id, student.id, 'viewer');
    const personalOpen = listPersonalCollectionsForUser(student.id).find((c) => c.spaceId === open.id)!;
    expect(personalOpen).toBeTruthy();

    // 个人牌集有牌局时拒绝删除
    getDb().prepare('INSERT INTO boards (collection_id, pbn) VALUES (?, ?)').run(personalOpen.id, '[Event "x"]');
    expect(() => deleteSpace(open.id)).toThrow('还有 1 副牌局');
    expect(getSpaceBySlug('open-space')).not.toBeNull();

    // 仍是成员的主空间时拒绝删除，避免误删已注册同学的主空间
    getDb().prepare('DELETE FROM boards WHERE collection_id = ?').run(personalOpen.id);
    expect(() => deleteSpace(open.id)).toThrow('位成员的主空间');
    expect(getSpaceBySlug('open-space')).not.toBeNull();

    // 调整主空间到合工之家后，可删除：成员关系、空个人牌集、空间一并清理
    adminUpdateUser(student.id, 'set_primary_space', { spaceId: hegong.id });
    deleteSpace(open.id);
    expect(getSpaceBySlug('open-space')).toBeNull();
    expect(listAdminSpaces().some((s) => s.id === open.id)).toBe(false);
    expect(listPersonalCollectionsForUser(student.id).some((c) => c.spaceId === open.id)).toBe(false);
    expect(getDb().prepare('SELECT 1 AS ok FROM space_members WHERE space_id = ?').get(open.id)).toBeUndefined();
    const memberships = listUserMemberships(student.id);
    expect(memberships.some((m) => m.spaceId === open.id)).toBe(false);
    expect(memberships.find((m) => m.spaceId === hegong.id)?.isPrimary).toBe(true);
    // 没有成员的临时空间仍受牌集保护
    expect(() => deleteSpace(temp.id)).toThrow('还有 1 个牌集');
  });

  it('listSpaces 只统计公开牌集/牌局；公开空间列表可过滤私密', () => {
    const pro = getSpaceBySlug('pro-events')!;
    createCollection({ title: '公开赛事', slug: 'pub', isPublic: true, spaceId: pro.id });
    createCollection({ title: '私密赛事', slug: 'priv', isPublic: false, spaceId: pro.id });
    const space = getSpaceBySlug('pro-events')!;
    expect(space.collectionCount).toBe(1);
    expect(listSpaces({ includePrivate: true }).length).toBeGreaterThanOrEqual(3);
  });
});
