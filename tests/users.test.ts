import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbCache } from '@/lib/server/db';
import { createCollection } from '@/lib/server/importer';
import { getCollectionDetail, getSpaceBySlug, listCollections, listPersonalCollectionsForUser, listSpaces, listUploadTargetsForViewer } from '@/lib/server/queries';
import { verifyPassword } from '@/lib/server/passwords';
import {
  addOrUpdateSpaceMember,
  adminUpdateUser,
  authenticateUser,
  changeUserPassword,
  createSession,
  deleteUser,
  ensurePersonalCollectionsForUser,
  getEmergencyAdminUser,
  getUserById,
  listAdminSpaces,
  listAdminUsers,
  listUserMemberships,
  registerUser,
  removeSpaceMember,
  resolveSession,
  revokeSession,
  updateDisplayName,
  updateSpaceSettings,
} from '@/lib/server/users';
import { ANONYMOUS_VIEWER } from '@/lib/server/access';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;
const originalAdminPassword = process.env.ADMIN_PASSWORD;
const originalAdminUsername = process.env.ADMIN_USERNAME;
const ADMIN_PW = 'TestAdmin123';

beforeEach(() => {
  dbFile = path.join(os.tmpdir(), `hayato-users-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  process.env.DATABASE_PATH = dbFile;
  process.env.ADMIN_PASSWORD = ADMIN_PW;
  delete process.env.ADMIN_USERNAME;
  resetDbCache();
});

afterEach(() => {
  resetDbCache();
  if (originalPath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = originalPath;
  if (originalAdminPassword === undefined) delete process.env.ADMIN_PASSWORD;
  else process.env.ADMIN_PASSWORD = originalAdminPassword;
  if (originalAdminUsername === undefined) delete process.env.ADMIN_USERNAME;
  else process.env.ADMIN_USERNAME = originalAdminUsername;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${dbFile}${suffix}`, { force: true });
    } catch {
      /* ignore */
    }
  }
});

function registerDefault(username = 'alice', phone = '13900000001') {
  const hegong = getSpaceBySlug('hegong')!;
  return registerUser({ username, phone, password: 'Bridge1234', displayName: username, spaceId: hegong.id });
}

describe('users: 用户与审核流程', () => {
  it('首次启动创建内置管理员账号，可使用 ADMIN_PASSWORD 登录', () => {
    const admins = listAdminUsers();
    const admin = admins.find((u) => u.role === 'admin');
    expect(admin?.username).toBe('admin');
    expect(admin?.status).toBe('active');
    const user = authenticateUser('admin', ADMIN_PW);
    expect(user.role).toBe('admin');
    expect(() => authenticateUser('admin', 'wrong-pass-1')).toThrow('不正确');
    const raw = getDb().prepare('SELECT password_hash FROM users WHERE id = ?').get(admin!.id) as { password_hash: string };
    expect(verifyPassword(ADMIN_PW, raw.password_hash)).toBe(true);
  });

  it('管理员密码应急登录映射到内置管理员账号（最小 id 的可用管理员）', () => {
    const admin = getEmergencyAdminUser();
    expect(admin?.role).toBe('admin');
    expect(admin?.status).toBe('active');
    expect(admin?.username).toBe('admin');
    expect(listAdminUsers().find((u) => u.isBuiltinAdmin)?.id).toBe(admin?.id);
  });

  it('注册默认 pending：加入主空间（viewer）但不创建个人牌集，校验用户名/手机号/密码/开放空间', () => {
    const hegong = getSpaceBySlug('hegong')!;
    const user = registerDefault('Alice', '13900000001');
    expect(user.status).toBe('pending');
    expect(user.role).toBe('user');
    expect(user.displayName).toBe('Alice');
    const memberships = listUserMemberships(user.id);
    expect(memberships).toEqual([expect.objectContaining({ spaceId: hegong.id, role: 'viewer', isPrimary: true, personalCollectionId: null })]);
    expect(listPersonalCollectionsForUser(user.id)).toEqual([]);

    expect(() => registerUser({ username: 'alice', phone: '13900000002', password: 'Bridge1234', spaceId: hegong.id })).toThrow('用户名');
    expect(() => registerUser({ username: 'bob', phone: '13900000001', password: 'Bridge1234', spaceId: hegong.id })).toThrow('手机号');
    expect(() => registerUser({ username: 'bob', phone: '12345', password: 'Bridge1234', spaceId: hegong.id })).toThrow('手机号');
    expect(() => registerUser({ username: 'bob', phone: '13900000003', password: '12345678', spaceId: hegong.id })).toThrow('字母');
    const pro = getSpaceBySlug('pro-events')!;
    expect(() => registerUser({ username: 'bob', phone: '13900000003', password: 'Bridge1234', spaceId: pro.id })).toThrow('不开放注册');
    // 只有一个开放空间时省略 spaceId 默认加入该空间
    const byDefault = registerUser({ username: 'carol', phone: '13900000004', password: 'Bridge1234' });
    expect(byDefault.status).toBe('pending');
    // 多个开放空间时必须显式选择主空间
    updateSpaceSettings(pro.id, { allowRegister: true });
    expect(() => registerUser({ username: 'dave', phone: '13900000005', password: 'Bridge1234' })).toThrow('请选择');
  });

  it('审核通过后变为 active 并在主空间创建个人牌集（命名规则 u-{userId}-{spaceId}，幂等）', () => {
    const hegong = getSpaceBySlug('hegong')!;
    const user = registerDefault('张三', '13900000011');
    const updated = adminUpdateUser(user.id, 'approve');
    expect(updated.status).toBe('active');
    const personal = listPersonalCollectionsForUser(user.id);
    expect(personal).toHaveLength(1);
    expect(personal[0]).toMatchObject({
      slug: `u-${user.id}-${hegong.id}`,
      title: '张三的牌集',
      isPersonal: true,
      ownerUserId: user.id,
      spaceId: hegong.id,
      isPublic: true,
      category: '个人牌集',
      allowUpload: true,
    });
    adminUpdateUser(user.id, 'approve');
    expect(listPersonalCollectionsForUser(user.id)).toHaveLength(1);

    // 加入另一个默认不允许成员上传的空间：不自动创建个人牌集；开启上传后自动补建
    const oozora = getSpaceBySlug('oozora')!;
    addOrUpdateSpaceMember(oozora.id, user.id, 'editor');
    expect(listPersonalCollectionsForUser(user.id)).toHaveLength(1);
    updateSpaceSettings(oozora.id, { allowMemberUpload: true });
    expect(listPersonalCollectionsForUser(user.id)).toHaveLength(2);
    const memberships = listUserMemberships(user.id);
    expect(memberships.find((m) => m.spaceId === oozora.id)?.role).toBe('editor');
  });

  it('三个内置空间默认权限：仅合工之家开放注册与成员上传', () => {
    const pro = getSpaceBySlug('pro-events')!;
    const oozora = getSpaceBySlug('oozora')!;
    const hegong = getSpaceBySlug('hegong')!;
    for (const space of [pro, oozora]) {
      expect(space).toMatchObject({ isPublic: true, allowRegister: false, allowMemberUpload: false });
    }
    expect(hegong).toMatchObject({ isPublic: true, allowRegister: true, allowMemberUpload: true });
    expect(() => registerUser({ username: 'oozorauser', phone: '13900000091', password: 'Bridge1234', spaceId: oozora.id })).toThrow('不开放注册');
    expect(() => registerUser({ username: 'prouser', phone: '13900000092', password: 'Bridge1234', spaceId: pro.id })).toThrow('不开放注册');
  });

  it('pending 可登录但禁用后会话失效且无法登录；重置密码、改密码、改名生效', () => {
    const user = registerDefault('bob', '13900000022');
    const logged = authenticateUser('bob', 'Bridge1234');
    expect(logged.status).toBe('pending');
    const session = createSession(user.id);
    expect(resolveSession(session.token)?.id).toBe(user.id);

    updateDisplayName(user.id, 'Bob 新名');
    expect(getUserById(user.id)?.displayName).toBe('Bob 新名');
    changeUserPassword(user.id, 'Bridge1234', 'NewPass1234', session.token);
    expect(() => authenticateUser('bob', 'Bridge1234')).toThrow('不正确');
    expect(authenticateUser('13900000022', 'NewPass1234').id).toBe(user.id);
    expect(resolveSession(session.token)?.id).toBe(user.id); // 当前会话保留

    adminUpdateUser(user.id, 'disable');
    expect(resolveSession(session.token)).toBeNull();
    expect(() => authenticateUser('bob', 'NewPass1234')).toThrow('禁用');

    adminUpdateUser(user.id, 'enable');
    expect(authenticateUser('bob', 'NewPass1234').status).toBe('active');
    adminUpdateUser(user.id, 'reset_password', { password: 'Reset12345' });
    expect(() => authenticateUser('bob', 'NewPass1234')).toThrow('不正确');
    expect(authenticateUser('bob', 'Reset12345').id).toBe(user.id);
    revokeSession(session.token);
  });

  it('内置管理员不可禁用或降级；新设置的站点管理员可以禁用', () => {
    const admin = listAdminUsers().find((u) => u.isBuiltinAdmin)!;
    expect(admin.username).toBe('admin');
    expect(admin.role).toBe('admin');
    expect(() => adminUpdateUser(admin.id, 'disable')).toThrow('内置管理员账号不能禁用');
    expect(() => adminUpdateUser(admin.id, 'set_role', { role: 'user' })).toThrow('内置管理员账号不能降级');

    const user = registerDefault('newadmin', '13900000061');
    adminUpdateUser(user.id, 'approve');
    adminUpdateUser(user.id, 'set_role', { role: 'admin' });
    const promoted = listAdminUsers().find((u) => u.id === user.id)!;
    expect(promoted.role).toBe('admin');
    expect(promoted.isBuiltinAdmin).toBe(false);
    expect(adminUpdateUser(user.id, 'disable').status).toBe('disabled');
    expect(getUserById(admin.id)?.status).toBe('active');
    expect(listAdminSpaces().length).toBe(3);
  });

  it('管理员可更改用户主空间：选择未加入空间时自动加入只读成员，且始终只有唯一主空间', () => {
    const oozora = getSpaceBySlug('oozora')!;
    const user = registerDefault('primarytest', '13900000071');
    expect(() => adminUpdateUser(user.id, 'set_primary_space', { spaceId: 99999 })).toThrow('空间不存在');
    adminUpdateUser(user.id, 'approve');
    updateSpaceSettings(oozora.id, { allowMemberUpload: true });
    expect(listPersonalCollectionsForUser(user.id)).toHaveLength(1);

    adminUpdateUser(user.id, 'set_primary_space', { spaceId: oozora.id });
    const memberships = listUserMemberships(user.id);
    expect(memberships.filter((m) => m.isPrimary)).toHaveLength(1);
    expect(memberships.find((m) => m.isPrimary)).toMatchObject({ spaceId: oozora.id, role: 'viewer' });
    expect(listPersonalCollectionsForUser(user.id)).toHaveLength(2);
    const adminRow = listAdminUsers().find((u) => u.id === user.id)!;
    expect(adminRow.memberships.filter((m) => m.isPrimary)).toHaveLength(1);
    expect(adminRow.memberships.find((m) => m.isPrimary)?.spaceId).toBe(oozora.id);
  });

  it('管理员可修改用户手机号：校验格式与唯一性，列表返回新手机号与脱敏号', () => {
    const user = registerDefault('phonetest', '13900000081');
    const other = registerDefault('phoneother', '13900000082');
    const adminRow = listAdminUsers().find((u) => u.id === user.id)!;
    expect(adminRow.phone).toBe('13900000081');
    expect(adminRow.phoneMasked).toBe('139****0081');

    const updated = adminUpdateUser(user.id, 'set_phone', { phone: '139-0000-0099' });
    expect(updated.phone).toBe('13900000099');
    expect(authenticateUser('13900000099', 'Bridge1234').id).toBe(user.id);
    expect(() => authenticateUser('13900000081', 'Bridge1234')).toThrow();

    expect(() => adminUpdateUser(user.id, 'set_phone', { phone: '12345' })).toThrow('手机号');
    expect(() => adminUpdateUser(user.id, 'set_phone', { phone: '13900000082' })).toThrow('已被其他账号使用');
    expect(() => adminUpdateUser(other.id, 'set_phone', { phone: '13900000099' })).toThrow('已被其他账号使用');
  });

  it('管理员可删除用户：清理会话/成员关系/空个人牌集；内置管理员、当前账号与有牌局的个人牌集受保护', () => {
    const admin = listAdminUsers().find((u) => u.isBuiltinAdmin)!;
    expect(() => deleteUser(admin.id)).toThrow('内置管理员账号不能删除');

    const user = registerDefault('deleteme', '13900000085');
    adminUpdateUser(user.id, 'approve');
    expect(listPersonalCollectionsForUser(user.id)).toHaveLength(1);
    const session = createSession(user.id);
    expect(() => deleteUser(user.id, { id: user.id })).toThrow('当前登录');

    deleteUser(user.id);
    expect(getUserById(user.id)).toBeNull();
    expect(listAdminUsers().some((u) => u.id === user.id)).toBe(false);
    expect(listUserMemberships(user.id)).toEqual([]);
    expect(resolveSession(session.token)).toBeNull();
    expect(listPersonalCollectionsForUser(user.id)).toEqual([]);
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM space_members WHERE user_id = ?').get(user.id)).toEqual({ n: 0 });

    // 个人牌集有牌局时拒绝删除，避免误删数据
    const owner = registerDefault('hasboards', '13900000086');
    adminUpdateUser(owner.id, 'approve');
    const personal = listPersonalCollectionsForUser(owner.id)[0]!;
    getDb().prepare('INSERT INTO boards (collection_id, pbn) VALUES (?, ?)').run(personal.id, '[Event "x"]');
    expect(() => deleteUser(owner.id)).toThrow('还有 1 副牌局');
    expect(getUserById(owner.id)).not.toBeNull();
  });
});

describe('permissions: 可见性与上传目标', () => {
  it('个人牌集默认公开；切私密后仅本人+管理员可见，同空间成员不可见', () => {
    const hegong = getSpaceBySlug('hegong')!;
    const owner = registerDefault('owner', '13900000031');
    adminUpdateUser(owner.id, 'approve');
    const other = registerDefault('other', '13900000032');
    adminUpdateUser(other.id, 'approve');
    const personal = listPersonalCollectionsForUser(owner.id)[0]!;
    const ownerViewer = { userId: owner.id, isAdmin: false };
    const otherViewer = { userId: other.id, isAdmin: false };
    const adminViewer = { userId: null, isAdmin: true };

    expect(listCollections({ viewer: ANONYMOUS_VIEWER }).map((c) => c.slug)).toContain(personal.slug);
    expect(listCollections({ viewer: otherViewer }).map((c) => c.slug)).toContain(personal.slug);
    expect(getCollectionDetail(personal.slug, { viewer: ANONYMOUS_VIEWER })).not.toBeNull();

    // 设为私密（与 PATCH /api/me/collections 等效）
    getDb().prepare('UPDATE collections SET is_public = 0 WHERE id = ?').run(personal.id);

    expect(getCollectionDetail(personal.slug, { viewer: ANONYMOUS_VIEWER })).toBeNull();
    expect(getCollectionDetail(personal.slug, { viewer: otherViewer })).toBeNull();
    expect(getCollectionDetail(personal.slug, { viewer: ownerViewer })).not.toBeNull();
    expect(getCollectionDetail(personal.slug, { viewer: adminViewer })).not.toBeNull();
    expect(listCollections({ viewer: otherViewer }).map((c) => c.slug)).not.toContain(personal.slug);
    expect(listCollections({ viewer: ownerViewer }).map((c) => c.slug)).toContain(personal.slug);
    expect(hegong.isPublic).toBe(true);
  });

  it('私密空间仅成员与管理员可见；普通牌集私密时空间成员可读', () => {
    const hegong = getSpaceBySlug('hegong')!;
    const member = registerDefault('member', '13900000041');
    adminUpdateUser(member.id, 'approve');
    const outsider = registerDefault('outsider', '13900000042');
    adminUpdateUser(outsider.id, 'approve');
    createCollection({ title: '空间内部牌集', slug: 'inner', isPublic: false, spaceId: hegong.id });

    const memberViewer = { userId: member.id, isAdmin: false };
    const outsiderViewer = { userId: outsider.id, isAdmin: false };
    // 私密普通牌集：匿名不可见，空间成员可见
    expect(listCollections({ viewer: ANONYMOUS_VIEWER }).map((c) => c.slug)).not.toContain('inner');
    expect(listCollections({ viewer: memberViewer }).map((c) => c.slug)).toContain('inner');
    // 移出合工空间、只加入 Oozora空间后仍看不到合工空间的私密牌集
    const oozora = getSpaceBySlug('oozora')!;
    removeSpaceMember(hegong.id, outsider.id);
    addOrUpdateSpaceMember(oozora.id, outsider.id, 'viewer');
    expect(listCollections({ viewer: outsiderViewer }).map((c) => c.slug)).not.toContain('inner');

    // 将合工之家设为私密空间：匿名看不到空间与其中公开牌集，成员仍可见
    updateSpaceSettings(hegong.id, { isPublic: false });
    expect(listSpaces({ viewer: ANONYMOUS_VIEWER }).map((s) => s.slug)).not.toContain('hegong');
    expect(listSpaces({ viewer: memberViewer }).map((s) => s.slug)).toContain('hegong');
    expect(listCollections({ viewer: ANONYMOUS_VIEWER }).some((c) => c.spaceId === hegong.id)).toBe(false);
    expect(listCollections({ viewer: memberViewer }).some((c) => c.spaceId === hegong.id)).toBe(true);
    expect(getSpaceBySlug('hegong')?.isPublic).toBe(false);
  });

  it('上传目标：匿名无；审核通过用户只有自己的个人牌集；空间 owner/editor 仅可见公开且开启上传的非个人牌集', () => {
    const hegong = getSpaceBySlug('hegong')!;
    const pending = registerDefault('pending', '13900000051');
    expect(listUploadTargetsForViewer(ANONYMOUS_VIEWER)).toEqual([]);
    expect(listUploadTargetsForViewer({ userId: pending.id, isAdmin: false })).toEqual([]);

    adminUpdateUser(pending.id, 'approve');
    const personal = listPersonalCollectionsForUser(pending.id)[0]!;
    const targets = listUploadTargetsForViewer({ userId: pending.id, isAdmin: false });
    expect(targets.map((t) => t.slug)).toEqual([personal.slug]);
    expect(targets[0]!.isPersonal).toBe(true);
    expect(targets[0]).toMatchObject({
      spaceSlug: 'hegong',
      spaceTitle: '合工之家空间',
      isPrimarySpace: true,
    });

    const shared = createCollection({ title: '共享上传区', slug: 'shared-up', isPublic: true, allowUpload: true, spaceId: hegong.id });
    const sharedEdit = createCollection({ title: '可编辑但未开上传', slug: 'shared-edit', isPublic: true, allowUpload: false, spaceId: hegong.id });
    const sharedPrivate = createCollection({ title: '私密但开启上传', slug: 'shared-private', isPublic: false, allowUpload: true, spaceId: hegong.id });
    // 普通成员(viewer) 不能上传到非个人牌集
    expect(listUploadTargetsForViewer({ userId: pending.id, isAdmin: false }).map((t) => t.slug)).not.toContain('shared-up');
    // 空间编辑者也只能看到同时「公开 + 开启上传」的非个人牌集；关闭上传开关或私密牌集不可选
    addOrUpdateSpaceMember(hegong.id, pending.id, 'editor');
    expect(listUploadTargetsForViewer({ userId: pending.id, isAdmin: false }).map((t) => t.slug)).toEqual([
      personal.slug,
      'shared-up',
    ]);
    expect(shared && sharedEdit && sharedPrivate).toBeTruthy();
    // 加入另一个允许上传的空间：主空间的个人牌集排在最前，其他空间紧随其后
    const oozora = getSpaceBySlug('oozora')!;
    updateSpaceSettings(oozora.id, { allowMemberUpload: true });
    addOrUpdateSpaceMember(oozora.id, pending.id, 'viewer');
    const oozoraPersonal = listPersonalCollectionsForUser(pending.id).find((c) => c.spaceId === oozora.id)!;
    const multi = listUploadTargetsForViewer({ userId: pending.id, isAdmin: false });
    expect(multi.map((t) => t.slug)).toEqual([personal.slug, 'shared-up', oozoraPersonal.slug]);
    expect(multi[0]).toMatchObject({ spaceSlug: 'hegong', isPrimarySpace: true });
    expect(multi[2]).toMatchObject({
      spaceSlug: 'oozora',
      spaceTitle: 'Oozora空间',
      isPrimarySpace: false,
      isPersonal: true,
    });
    // 管理员更改主空间后，新主空间的个人牌集自动排到最前
    adminUpdateUser(pending.id, 'set_primary_space', { spaceId: oozora.id });
    const reordered = listUploadTargetsForViewer({ userId: pending.id, isAdmin: false });
    expect(reordered.map((t) => t.slug)).toEqual([oozoraPersonal.slug, personal.slug, 'shared-up']);
    expect(reordered[0]).toMatchObject({ spaceSlug: 'oozora', isPrimarySpace: true });
    expect(reordered[1]).toMatchObject({ spaceSlug: 'hegong', isPrimarySpace: false });

    // 站点管理员账号：公开且开启上传的牌集 + 自己的个人牌集（未开上传/私密牌集不可选）
    const builtinAdmin = listAdminUsers().find((u) => u.isBuiltinAdmin)!;
    const adminViewer = { userId: builtinAdmin.id, isAdmin: true };
    expect(listUploadTargetsForViewer(adminViewer).some((t) => t.isPersonal)).toBe(false);
    addOrUpdateSpaceMember(hegong.id, builtinAdmin.id, 'viewer');
    const adminWithSpace = listUploadTargetsForViewer(adminViewer);
    expect(adminWithSpace.some((t) => t.slug === 'shared-up')).toBe(true);
    expect(adminWithSpace.some((t) => t.slug === 'shared-edit' || t.slug === 'shared-private')).toBe(false);
    expect(adminWithSpace.find((t) => t.isPersonal)).toMatchObject({
      slug: `u-${builtinAdmin.id}-${hegong.id}`,
      spaceSlug: 'hegong',
      spaceTitle: '合工之家空间',
      isPrimarySpace: true,
    });
    expect(ensurePersonalCollectionsForUser(pending.id)).toBeUndefined();
  });

  it('空间关闭上传时公开且开启 allow_upload 的牌集也不可上传（含站点管理员）；空间管理返回关联牌集与所有者', () => {
    const oozora = getSpaceBySlug('oozora')!;
    const hegong = getSpaceBySlug('hegong')!;
    const uploadId = createCollection({ title: '牌友上传', slug: 'uploads', isPublic: true, allowUpload: true, spaceId: oozora.id });
    expect(uploadId).toBeGreaterThan(0);
    expect(getCollectionDetail('uploads')?.allowUpload).toBe(true);
    const builtinAdmin = listAdminUsers().find((u) => u.isBuiltinAdmin)!;
    const adminViewer = { userId: builtinAdmin.id, isAdmin: true };

    // 空间默认 allow_member_upload=0：即使牌集公开且开启 allow_upload，也不出现在管理员上传目标
    expect(listUploadTargetsForViewer(adminViewer).map((t) => t.slug)).not.toContain('uploads');

    // 空间管理返回关联牌集与上传开关状态
    const oozoraRow = listAdminSpaces().find((s) => s.id === oozora.id)!;
    expect(oozoraRow.collections).toEqual([
      expect.objectContaining({
        slug: 'uploads',
        title: '牌友上传',
        isPersonal: false,
        isPublic: true,
        allowUpload: true,
        ownerUserId: null,
      }),
    ]);

    // 开启空间上传后才成为可选目标
    updateSpaceSettings(oozora.id, { allowMemberUpload: true });
    expect(listUploadTargetsForViewer(adminViewer).map((t) => t.slug)).toContain('uploads');

    // 合工之家空间管理中能看到个人牌集及其所有者
    const owner = registerDefault('owner', '13900000061');
    adminUpdateUser(owner.id, 'approve');
    const hegongRow = listAdminSpaces().find((s) => s.id === hegong.id)!;
    const personal = hegongRow.collections.find((c) => c.ownerUserId === owner.id)!;
    expect(personal).toMatchObject({
      slug: `u-${owner.id}-${hegong.id}`,
      isPersonal: true,
      isPublic: true,
      allowUpload: true,
      ownerName: 'owner',
    });
    expect(hegongRow.collections.find((c) => c.slug === 'uploads')).toBeUndefined();
  });
});

describe('users: 用户等级与创始版', () => {
  it('管理员可设置普通 / 充值等级与创始版标识，非法等级被拒绝', () => {
    const user = registerDefault('tieruser', '13900000071');
    expect(user.tier).toBe('normal');
    expect(user.isFounder).toBe(false);

    const vip = adminUpdateUser(user.id, 'set_tier', { tier: 'vip' });
    expect(vip.tier).toBe('vip');
    expect(getUserById(user.id)?.tier).toBe('vip');

    const founder = adminUpdateUser(user.id, 'set_founder', { founder: true });
    expect(founder.isFounder).toBe(true);
    const row = listAdminUsers().find((u) => u.id === user.id)!;
    expect(row).toMatchObject({ tier: 'vip', isFounder: true, isBuiltinAdmin: false });

    const cleared = adminUpdateUser(user.id, 'set_founder', { founder: false });
    expect(cleared.isFounder).toBe(false);
    expect(() => adminUpdateUser(user.id, 'set_tier', { tier: 'gold' as never })).toThrow('用户等级参数不正确');
  });
});
