import { createHash, randomBytes } from 'node:crypto';
import { getDb, nowIso, withTransaction } from './db';
import { hashPassword, passwordProblem, verifyPassword, verifyPasswordDummy } from './passwords';
import { createCollection } from './importer';
import { isSpaceRole, type SpaceRole, SPACE_ROLES } from './access';

export const SESSION_TTL_SECONDS = 30 * 24 * 3600;
const USERNAME_RE = /^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/;
const PHONE_RE = /^1[3-9]\d{9}$/;

export type UserRole = 'user' | 'admin';
export type UserStatus = 'pending' | 'active' | 'disabled';
/** 用户等级：normal 普通注册用户 / vip 充值打赏用户 */
export type UserTier = 'normal' | 'vip';

export interface SessionUser {
  id: number;
  username: string;
  phone: string | null;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  tier: UserTier;
  /** 创始版用户（徽章标识，享有 vip 等级权益） */
  isFounder: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface UserMembership {
  spaceId: number;
  spaceSlug: string;
  spaceTitle: string;
  role: SpaceRole;
  isPrimary: boolean;
  joinedAt: string;
  personalCollectionId: number | null;
  personalCollectionSlug: string | null;
}

interface RawUserRow {
  id: number;
  username: string;
  phone: string | null;
  display_name: string;
  role: string;
  status: string;
  tier?: string | null;
  is_founder?: number | null;
  created_at: string;
  last_login_at: string | null;
}

function mapUser(row: RawUserRow): SessionUser {
  return {
    id: row.id,
    username: row.username,
    phone: row.phone ?? null,
    displayName: row.display_name || row.username,
    role: row.role === 'admin' ? 'admin' : 'user',
    status: row.status === 'disabled' ? 'disabled' : row.status === 'pending' ? 'pending' : 'active',
    tier: row.tier === 'vip' ? 'vip' : 'normal',
    isFounder: Boolean(row.is_founder),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? null,
  };
}

export function normalizeUsername(input: string): string {
  return String(input ?? '').trim().toLowerCase();
}

export function normalizePhone(input: string): string {
  return String(input ?? '').trim().replace(/[\s-]/g, '');
}

export function maskPhone(phone: string | null | undefined): string {
  const p = phone ?? '';
  if (!p) return '';
  if (p.length < 7) return `${p.slice(0, 1)}***`;
  return `${p.slice(0, 3)}****${p.slice(-4)}`;
}

export function getUserById(id: number): SessionUser | null {
  const row = getDb()
    .prepare('SELECT id, username, phone, display_name, role, status, tier, is_founder, created_at, last_login_at FROM users WHERE id = ?')
    .get(id) as RawUserRow | undefined;
  return row ? mapUser(row) : null;
}

/** 管理员密码应急登录对应的内置管理员账号（最小 id 的可用管理员） */
export function getEmergencyAdminUser(): SessionUser | null {
  const db = getDb();
  const row = db
    .prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'active' ORDER BY id ASC LIMIT 1")
    .get() as { id: number } | undefined;
  if (!row) return null;
  const now = nowIso();
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, row.id);
  return getUserById(Number(row.id));
}

export function getUserByUsername(username: string): SessionUser | null {
  const row = getDb()
    .prepare('SELECT id, username, phone, display_name, role, status, tier, is_founder, created_at, last_login_at FROM users WHERE username = ? COLLATE NOCASE')
    .get(normalizeUsername(username)) as RawUserRow | undefined;
  return row ? mapUser(row) : null;
}

export interface RegisterInput {
  username: string;
  phone: string;
  password: string;
  displayName?: string;
  spaceId?: number | null;
}

interface RegisterableSpace {
  id: number;
  slug: string;
  title: string;
  allow_member_upload: number;
}

function resolveRegisterSpace(db: ReturnType<typeof getDb>, requestedId?: number | null): RegisterableSpace {
  const spaces = db
    .prepare('SELECT id, slug, title, allow_member_upload FROM spaces WHERE allow_register = 1 ORDER BY sort_order ASC, id ASC')
    .all() as unknown as RegisterableSpace[];
  if (spaces.length === 0) throw new Error('暂未开放注册，请联系管理员');
  if (requestedId !== null && requestedId !== undefined) {
    const hit = spaces.find((s) => s.id === Number(requestedId));
    if (!hit) throw new Error('所选主空间当前不开放注册');
    return hit;
  }
  if (spaces.length === 1) return spaces[0]!;
  throw new Error('请选择要加入的主空间');
}

/** 为用户在指定空间创建个人牌集（幂等；按 owner + space 查重） */
export function createPersonalCollection(
  db: ReturnType<typeof getDb>,
  user: { id: number; displayName?: string; username?: string },
  space: { id: number; title: string },
): number {
  const existing = db
    .prepare('SELECT id FROM collections WHERE owner_user_id = ? AND space_id = ? AND is_personal = 1')
    .get(user.id, space.id) as { id: number } | undefined;
  if (existing) return existing.id;
  const name = user.displayName || user.username || `用户${user.id}`;
  return createCollection(
    {
      title: `${name}的牌集`,
      slug: `u-${user.id}-${space.id}`,
      subtitle: `${space.title} · 个人牌集`,
      description: '通过本地牌库上传的个人牌局，可在「我的」页面修改名称或切换公开 / 私密。',
      kind: 'set',
      category: '个人牌集',
      isPublic: true,
      allowUpload: true,
      spaceId: space.id,
      ownerUserId: user.id,
      isPersonal: true,
    },
    db,
  );
}

/** 若用户在该空间为成员且空间允许成员上传，确保其个人牌集存在 */
export function ensurePersonalCollectionForSpace(userId: number, spaceId: number): number | null {
  const db = getDb();
  const space = db
    .prepare('SELECT id, title, allow_member_upload FROM spaces WHERE id = ?')
    .get(spaceId) as { id: number; title: string; allow_member_upload: number } | undefined;
  if (!space || !space.allow_member_upload) return null;
  const member = db.prepare('SELECT 1 AS ok FROM space_members WHERE space_id = ? AND user_id = ?').get(spaceId, userId);
  if (!member) return null;
  const user = getUserById(userId);
  if (!user) return null;
  return createPersonalCollection(db, { id: user.id, displayName: user.displayName, username: user.username }, space);
}

/** 审核通过 / 启用后，为用户的每个允许上传空间补齐个人牌集 */
export function ensurePersonalCollectionsForUser(userId: number): void {
  const rows = getDb()
    .prepare(
      `SELECT m.space_id FROM space_members m JOIN spaces s ON s.id = m.space_id
       WHERE m.user_id = ? AND s.allow_member_upload = 1`,
    )
    .all(userId) as unknown as { space_id: number }[];
  for (const row of rows) ensurePersonalCollectionForSpace(userId, Number(row.space_id));
}

/**
 * 兜底确保用户有可用的个人牌集：先查已有；再按成员关系补齐；
 * 若仍没有（例如管理员账号不在任何空间成员表里），在首个可上传空间为其补建。
 */
export function ensurePersonalCollectionAnywhere(userId: number): number | null {
  const db = getDb();
  const findExisting = (): number | null => {
    const row = db
      .prepare('SELECT id FROM collections WHERE owner_user_id = ? AND is_personal = 1 ORDER BY id ASC LIMIT 1')
      .get(userId) as { id: number } | undefined;
    return row ? row.id : null;
  };
  const existing = findExisting();
  if (existing !== null) return existing;
  ensurePersonalCollectionsForUser(userId);
  const afterMembership = findExisting();
  if (afterMembership !== null) return afterMembership;
  const user = getUserById(userId);
  if (!user) return null;
  const space = db
    .prepare('SELECT id, title FROM spaces ORDER BY allow_member_upload DESC, id ASC LIMIT 1')
    .get() as { id: number; title: string } | undefined;
  if (!space) return null;
  return createPersonalCollection(db, { id: user.id, displayName: user.displayName, username: user.username }, space);
}

/**
 * 注册新用户：校验、创建待审核用户（status='pending'）、加入主空间（viewer）。
 * 审核通过前只能读取；个人牌集在管理员审核通过后才自动创建。
 */
export function registerUser(input: RegisterInput): SessionUser {
  const username = normalizeUsername(input.username);
  const phone = normalizePhone(input.phone);
  const password = String(input.password ?? '');
  const displayName = String(input.displayName ?? '').trim().slice(0, 30) || username;

  if (!USERNAME_RE.test(username)) throw new Error('用户名需为 2-20 位字母、数字、下划线或中文');
  if (!PHONE_RE.test(phone)) throw new Error('请输入正确的 11 位手机号');
  const pwProblem = passwordProblem(password);
  if (pwProblem) throw new Error(pwProblem);

  const db = getDb();
  const space = resolveRegisterSpace(db, input.spaceId);

  return withTransaction((tx) => {
    const dupUser = tx.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username) as { id: number } | undefined;
    if (dupUser) throw new Error('该用户名已被使用');
    const dupPhone = tx.prepare('SELECT id FROM users WHERE phone = ?').get(phone) as { id: number } | undefined;
    if (dupPhone) throw new Error('该手机号已被注册');
    const now = nowIso();
    const hash = hashPassword(password);
    const res = tx
      .prepare(
        "INSERT INTO users (username, phone, display_name, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, 'user', 'pending', ?)",
      )
      .run(username, phone, displayName, hash, now);
    const userId = Number(res.lastInsertRowid);
    tx.prepare("INSERT INTO space_members (space_id, user_id, role, is_primary, created_at) VALUES (?, ?, 'viewer', 1, ?)").run(
      space.id,
      userId,
      now,
    );
    const created = getUserById(userId);
    if (!created) throw new Error('创建账号失败');
    return created;
  });
}

/** 用户名或手机号 + 密码登录；统一错误文案，禁用账号单独提示 */
export function authenticateUser(identifier: string, password: string): SessionUser {
  const raw = String(identifier ?? '').trim();
  const pwd = String(password ?? '');
  if (!raw || !pwd) throw new Error('请输入账号和密码');
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE OR phone = ? ORDER BY id ASC LIMIT 1')
    .get(normalizeUsername(raw), normalizePhone(raw)) as (RawUserRow & { password_hash: string }) | undefined;
  if (!row) {
    verifyPasswordDummy(pwd);
    throw new Error('用户名/手机号或密码不正确');
  }
  if (!verifyPassword(pwd, row.password_hash)) throw new Error('用户名/手机号或密码不正确');
  if (row.status === 'disabled') throw new Error('账号已被禁用，请联系管理员');
  const now = nowIso();
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, row.id);
  return mapUser({ ...row, last_login_at: now });
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface SessionMeta {
  ip?: string;
  userAgent?: string;
}

/** 创建登录会话：仅存 token 的 sha256，30 天有效 */
export function createSession(userId: number, meta: SessionMeta = {}, nowSeconds = Math.floor(Date.now() / 1000)): { token: string; expiresAt: number } {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowSeconds);
  const token = randomBytes(32).toString('base64url');
  const expiresAt = nowSeconds + SESSION_TTL_SECONDS;
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    hashSessionToken(token),
    userId,
    expiresAt,
    nowIso(),
    nowIso(),
    (meta.ip ?? '').slice(0, 80),
    (meta.userAgent ?? '').slice(0, 300),
  );
  return { token, expiresAt };
}

/** 解析会话 token：过期 / 用户被禁用时自动失效 */
export function resolveSession(token: string | undefined | null, nowSeconds = Math.floor(Date.now() / 1000)): SessionUser | null {
  if (!token) return null;
  const db = getDb();
  const tokenHash = hashSessionToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.phone, u.display_name, u.role, u.status, u.tier, u.is_founder, u.created_at, u.last_login_at,
              s.expires_at, s.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as (RawUserRow & { expires_at: number; last_seen_at: string | null }) | undefined;
  if (!row) return null;
  if (Number(row.expires_at) <= nowSeconds) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  if (row.status === 'disabled') {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  // 降低写库频率：最多每 5 分钟更新一次 last_seen_at
  const seen = row.last_seen_at ? Date.parse(row.last_seen_at.replace(' ', 'T') + 'Z') : 0;
  if (!seen || Date.now() - seen > 5 * 60 * 1000) {
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(nowIso(), tokenHash);
  }
  return mapUser(row);
}

export function revokeSession(token: string | undefined | null): void {
  if (!token) return;
  getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token));
}

export function revokeAllUserSessions(userId: number, exceptToken?: string | null): void {
  const db = getDb();
  if (exceptToken) {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, hashSessionToken(exceptToken));
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

export function updateDisplayName(userId: number, displayName: string): SessionUser {
  const name = String(displayName ?? '').trim();
  if (name.length < 1 || name.length > 30) throw new Error('显示名称需为 1-30 个字符');
  getDb().prepare('UPDATE users SET display_name = ? WHERE id = ?').run(name, userId);
  const user = getUserById(userId);
  if (!user) throw new Error('用户不存在');
  return user;
}

export function changeUserPassword(userId: number, currentPassword: string, newPassword: string, keepToken?: string | null): void {
  const db = getDb();
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId) as { password_hash: string } | undefined;
  if (!row) throw new Error('用户不存在');
  if (!verifyPassword(String(currentPassword ?? ''), row.password_hash)) throw new Error('当前密码不正确');
  const problem = passwordProblem(String(newPassword ?? ''));
  if (problem) throw new Error(problem);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(newPassword)), userId);
  revokeAllUserSessions(userId, keepToken ?? null);
}

export function listUserMemberships(userId: number): UserMembership[] {
  const rows = getDb()
    .prepare(
      `SELECT m.space_id, m.role, m.is_primary, m.created_at, s.slug AS space_slug, s.title AS space_title,
              c.id AS personal_id, c.slug AS personal_slug
       FROM space_members m
       JOIN spaces s ON s.id = m.space_id
       LEFT JOIN collections c ON c.is_personal = 1 AND c.owner_user_id = m.user_id AND c.space_id = m.space_id
       WHERE m.user_id = ?
       ORDER BY m.is_primary DESC, s.sort_order ASC, s.id ASC`,
    )
    .all(userId) as unknown as {
      space_id: number;
      role: string;
      is_primary: number;
      created_at: string;
      space_slug: string;
      space_title: string;
      personal_id: number | null;
      personal_slug: string | null;
    }[];
  return rows.map((r) => ({
    spaceId: r.space_id,
    spaceSlug: r.space_slug,
    spaceTitle: r.space_title,
    role: isSpaceRole(r.role) ? r.role : 'viewer',
    isPrimary: Boolean(r.is_primary),
    joinedAt: r.created_at,
    personalCollectionId: r.personal_id ?? null,
    personalCollectionSlug: r.personal_slug ?? null,
  }));
}

/* --------------------------- 后台管理：用户 --------------------------- */

export interface AdminUserRow {
  id: number;
  username: string;
  /** 完整手机号仅用于后台编辑弹窗回填；列表展示仍使用 phoneMasked */
  phone: string | null;
  phoneMasked: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  tier: UserTier;
  isFounder: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  /** 首次启动自动创建的内置管理员账号（不可禁用/降级） */
  isBuiltinAdmin: boolean;
  memberships: { spaceId: number; spaceTitle: string; role: SpaceRole; isPrimary: boolean }[];
}

export function listAdminUsers(): AdminUserRow[] {
  const db = getDb();
  const users = db
    .prepare('SELECT id, username, phone, display_name, role, status, tier, is_founder, created_at, last_login_at FROM users ORDER BY id DESC')
    .all() as unknown as RawUserRow[];
  const members = db
    .prepare(
      `SELECT m.user_id, m.space_id, m.role, m.is_primary, s.title AS space_title
       FROM space_members m JOIN spaces s ON s.id = m.space_id
       ORDER BY m.is_primary DESC, s.sort_order ASC, s.id ASC`,
    )
    .all() as unknown as {
    user_id: number;
    space_id: number;
    role: string;
    is_primary: number;
    space_title: string;
  }[];
  const builtinAdmin = db
    .prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1")
    .get() as { id: number } | undefined;
  const byUser = new Map<number, AdminUserRow['memberships']>();
  for (const m of members) {
    const list = byUser.get(m.user_id) ?? [];
    list.push({
      spaceId: m.space_id,
      spaceTitle: m.space_title,
      role: isSpaceRole(m.role) ? m.role : 'viewer',
      isPrimary: Boolean(m.is_primary),
    });
    byUser.set(m.user_id, list);
  }
  return users.map((u) => ({
    id: u.id,
    username: u.username,
    phone: u.phone ?? null,
    phoneMasked: maskPhone(u.phone),
    displayName: u.display_name || u.username,
    role: u.role === 'admin' ? 'admin' : 'user',
    status: u.status === 'disabled' ? 'disabled' : u.status === 'pending' ? 'pending' : 'active',
    tier: u.tier === 'vip' ? 'vip' : 'normal',
    isFounder: Boolean(u.is_founder),
    createdAt: u.created_at,
    lastLoginAt: u.last_login_at ?? null,
    isBuiltinAdmin: Boolean(builtinAdmin && builtinAdmin.id === u.id && u.role === 'admin'),
    memberships: byUser.get(u.id) ?? [],
  }));
}

export function countPendingUsers(): number {
  const row = getDb().prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'pending'").get() as { n: number };
  return Number(row.n);
}

function activeAdminCount(): number {
  const row = getDb().prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'").get() as { n: number };
  return Number(row.n);
}

/** 内置管理员 = 首次启动时自动创建的第一个管理员账号（最小 id） */
function isBuiltinAdminId(db: ReturnType<typeof getDb>, userId: number): boolean {
  const row = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1").get() as { id: number } | undefined;
  return Boolean(row && row.id === userId);
}

/** 供页面 / API 判断某用户是否为内置管理员账号 */
export function isBuiltinAdminUser(userId: number): boolean {
  return isBuiltinAdminId(getDb(), userId);
}

export type AdminUserAction =
  | 'approve'
  | 'enable'
  | 'disable'
  | 'reset_password'
  | 'set_role'
  | 'set_primary_space'
  | 'set_tier'
  | 'set_founder'
  | 'set_phone';

export function adminUpdateUser(
  targetId: number,
  action: AdminUserAction,
  payload: { password?: string; role?: UserRole; spaceId?: number; tier?: UserTier; founder?: boolean; phone?: string } = {},
): SessionUser {
  const db = getDb();
  const target = getUserById(targetId);
  if (!target) throw new Error('用户不存在');

  if (action === 'approve' || action === 'enable') {
    db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(targetId);
    ensurePersonalCollectionsForUser(targetId);
  } else if (action === 'disable') {
    if (isBuiltinAdminId(db, targetId)) {
      throw new Error('内置管理员账号不能禁用');
    }
    if (target.role === 'admin' && target.status === 'active' && activeAdminCount() <= 1) {
      throw new Error('至少保留一个可用的管理员账号');
    }
    db.prepare("UPDATE users SET status = 'disabled' WHERE id = ?").run(targetId);
    revokeAllUserSessions(targetId);
  } else if (action === 'reset_password') {
    const pwd = String(payload.password ?? '');
    const problem = passwordProblem(pwd);
    if (problem) throw new Error(problem);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(pwd), targetId);
    revokeAllUserSessions(targetId);
  } else if (action === 'set_role') {
    const role = payload.role;
    if (role !== 'user' && role !== 'admin') throw new Error('角色参数不正确');
    if (role === 'user' && isBuiltinAdminId(db, targetId)) {
      throw new Error('内置管理员账号不能降级为普通用户');
    }
    if (role === 'user' && target.role === 'admin' && target.status === 'active' && activeAdminCount() <= 1) {
      throw new Error('至少保留一个可用的管理员账号');
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, targetId);
  } else if (action === 'set_primary_space') {
    const spaceId = Number(payload.spaceId);
    if (!Number.isFinite(spaceId) || spaceId <= 0) throw new Error('请选择要设为主空间的空间');
    const space = db.prepare('SELECT id FROM spaces WHERE id = ?').get(spaceId) as { id: number } | undefined;
    if (!space) throw new Error('空间不存在');
    withTransaction((tx) => {
      const member = tx.prepare('SELECT 1 AS ok FROM space_members WHERE user_id = ? AND space_id = ?').get(targetId, spaceId);
      if (!member) {
        // 管理员直接指定主空间时视为将用户加入该空间（默认只读成员），再切换唯一主空间
        tx.prepare('INSERT INTO space_members (space_id, user_id, role, is_primary, created_at) VALUES (?, ?, ?, 0, ?)').run(
          spaceId,
          targetId,
          'viewer',
          nowIso(),
        );
      }
      tx.prepare('UPDATE space_members SET is_primary = CASE WHEN space_id = ? THEN 1 ELSE 0 END WHERE user_id = ?').run(spaceId, targetId);
    });
    // 仅已审核通过的成员在允许上传的空间中补建个人牌集；待审核用户不提前创建
    if (target.status === 'active') ensurePersonalCollectionForSpace(targetId, spaceId);
  } else if (action === 'set_tier') {
    const tier = payload.tier;
    if (tier !== 'normal' && tier !== 'vip') throw new Error('用户等级参数不正确');
    db.prepare('UPDATE users SET tier = ? WHERE id = ?').run(tier, targetId);
  } else if (action === 'set_founder') {
    db.prepare('UPDATE users SET is_founder = ? WHERE id = ?').run(payload.founder ? 1 : 0, targetId);
  } else if (action === 'set_phone') {
    const phone = normalizePhone(payload.phone ?? '');
    if (!PHONE_RE.test(phone)) throw new Error('请输入正确的 11 位手机号');
    const dup = db.prepare('SELECT id FROM users WHERE phone = ? AND id <> ?').get(phone, targetId) as { id: number } | undefined;
    if (dup) throw new Error('该手机号已被其他账号使用');
    db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone, targetId);
  } else {
    throw new Error('不支持的操作');
  }
  const updated = getUserById(targetId);
  if (!updated) throw new Error('用户不存在');
  return updated;
}

/**
 * 删除用户（不可恢复）：级联清理登录会话、空间成员关系、AI 用量记录与空的个人牌集。
 * 内置管理员、当前登录账号与最后一个可用管理员不可删除；个人牌集中仍有牌局时需先清空。
 */
export function deleteUser(targetId: number, actor?: { id?: number | null }): void {
  const db = getDb();
  const target = getUserById(targetId);
  if (!target) throw new Error('用户不存在');
  if (isBuiltinAdminId(db, targetId)) {
    throw new Error('内置管理员账号不能删除');
  }
  if (actor?.id && actor.id === targetId) {
    throw new Error('不能删除当前登录的账号');
  }
  if (target.role === 'admin' && target.status === 'active' && activeAdminCount() <= 1) {
    throw new Error('至少保留一个可用的管理员账号');
  }
  const personals = db
    .prepare('SELECT id FROM collections WHERE owner_user_id = ? AND is_personal = 1')
    .all(targetId) as unknown as { id: number }[];
  if (personals.length > 0) {
    const ids = personals.map((c) => c.id);
    const row = db
      .prepare(`SELECT COUNT(*) AS n FROM boards WHERE collection_id IN (${ids.map(() => '?').join(',')})`)
      .get(...ids) as { n: number };
    if (Number(row.n) > 0) {
      throw new Error(`该用户的个人牌集中还有 ${row.n} 副牌局，请先清空个人牌集内容后再删除账号`);
    }
  }
  withTransaction((tx) => {
    // 兼容旧库外键未开启的场景，显式清理与用户关联的数据
    tx.prepare('UPDATE board_tags SET created_by = NULL WHERE created_by = ?').run(targetId);
    tx.prepare("DELETE FROM ai_usage WHERE scope = 'user' AND scope_key = ?").run(String(targetId));
    tx.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    tx.prepare('DELETE FROM space_members WHERE user_id = ?').run(targetId);
    tx.prepare('DELETE FROM collections WHERE owner_user_id = ? AND is_personal = 1').run(targetId);
    tx.prepare('DELETE FROM users WHERE id = ?').run(targetId);
  });
}

/* --------------------------- 后台管理：空间与成员 --------------------------- */

export interface AdminSpaceMember {
  userId: number;
  username: string;
  displayName: string;
  role: SpaceRole;
  isPrimary: boolean;
  joinedAt: string;
}

export interface AdminSpaceCollection {
  id: number;
  slug: string;
  title: string;
  isPersonal: boolean;
  isPublic: boolean;
  allowUpload: boolean;
  ownerUserId: number | null;
  ownerName: string;
}

export interface AdminSpaceRow {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  isPublic: boolean;
  allowRegister: boolean;
  allowMemberUpload: boolean;
  sortOrder: number;
  members: AdminSpaceMember[];
  collections: AdminSpaceCollection[];
}

export function listAdminSpaces(): AdminSpaceRow[] {
  const db = getDb();
  const spaces = db.prepare('SELECT * FROM spaces ORDER BY sort_order ASC, id ASC').all() as unknown as {
    id: number;
    slug: string;
    title: string;
    subtitle: string;
    description: string;
    is_public: number;
    allow_register: number;
    allow_member_upload: number;
    sort_order: number;
  }[];
  const members = db
    .prepare(
      `SELECT m.space_id, m.user_id, m.role, m.is_primary, m.created_at, u.username, u.display_name
       FROM space_members m JOIN users u ON u.id = m.user_id
       ORDER BY m.is_primary DESC, m.created_at ASC`,
    )
    .all() as unknown as {
    space_id: number;
    user_id: number;
    role: string;
    is_primary: number;
    created_at: string;
    username: string;
    display_name: string;
  }[];
  const bySpace = new Map<number, AdminSpaceMember[]>();
  for (const m of members) {
    const list = bySpace.get(m.space_id) ?? [];
    list.push({
      userId: m.user_id,
      username: m.username,
      displayName: m.display_name || m.username,
      role: isSpaceRole(m.role) ? m.role : 'viewer',
      isPrimary: Boolean(m.is_primary),
      joinedAt: m.created_at,
    });
    bySpace.set(m.space_id, list);
  }
  const collections = db
    .prepare(
      `SELECT c.space_id, c.id, c.slug, c.title, c.is_personal, c.is_public, c.allow_upload,
              c.owner_user_id, u.username AS owner_username, u.display_name AS owner_display_name
       FROM collections c
       LEFT JOIN users u ON u.id = c.owner_user_id
       ORDER BY c.space_id ASC, c.is_personal ASC, c.sort_order ASC, c.id ASC`,
    )
    .all() as unknown as {
    space_id: number;
    id: number;
    slug: string;
    title: string;
    is_personal: number;
    is_public: number;
    allow_upload: number;
    owner_user_id: number | null;
    owner_username: string | null;
    owner_display_name: string | null;
  }[];
  const collectionsBySpace = new Map<number, AdminSpaceCollection[]>();
  for (const c of collections) {
    const list = collectionsBySpace.get(c.space_id) ?? [];
    list.push({
      id: c.id,
      slug: c.slug,
      title: c.title,
      isPersonal: Boolean(c.is_personal),
      isPublic: Boolean(c.is_public),
      allowUpload: Boolean(c.allow_upload),
      ownerUserId: c.owner_user_id === null ? null : Number(c.owner_user_id),
      ownerName: c.owner_display_name || c.owner_username || '',
    });
    collectionsBySpace.set(c.space_id, list);
  }
  return spaces.map((s) => ({
    id: s.id,
    slug: s.slug,
    title: s.title,
    subtitle: s.subtitle ?? '',
    description: s.description ?? '',
    isPublic: Boolean(s.is_public),
    allowRegister: Boolean(s.allow_register),
    allowMemberUpload: Boolean(s.allow_member_upload),
    sortOrder: Number(s.sort_order ?? 0),
    members: bySpace.get(s.id) ?? [],
    collections: collectionsBySpace.get(s.id) ?? [],
  }));
}

export function getAdminSpace(id: number): AdminSpaceRow | null {
  return listAdminSpaces().find((s) => s.id === id) ?? null;
}

export function updateSpaceSettings(
  spaceId: number,
  patch: { isPublic?: boolean; allowRegister?: boolean; allowMemberUpload?: boolean },
): AdminSpaceRow {
  const db = getDb();
  const current = db.prepare('SELECT * FROM spaces WHERE id = ?').get(spaceId) as Record<string, unknown> | undefined;
  if (!current) throw new Error('空间不存在');
  const isPublic = patch.isPublic === undefined ? Number(current.is_public) : patch.isPublic ? 1 : 0;
  const allowRegister = patch.allowRegister === undefined ? Number(current.allow_register ?? 0) : patch.allowRegister ? 1 : 0;
  const allowMemberUpload = patch.allowMemberUpload === undefined ? Number(current.allow_member_upload ?? 1) : patch.allowMemberUpload ? 1 : 0;
  db.prepare(
    'UPDATE spaces SET is_public = ?, allow_register = ?, allow_member_upload = ?, updated_at = ? WHERE id = ?',
  ).run(isPublic, allowRegister, allowMemberUpload, nowIso(), spaceId);
  // 开启“成员可建个人牌集并上传”后，为已有成员补齐个人牌集
  if (allowMemberUpload) {
    const members = db.prepare('SELECT user_id FROM space_members WHERE space_id = ?').all(spaceId) as unknown as { user_id: number }[];
    for (const m of members) ensurePersonalCollectionForSpace(m.user_id, spaceId);
  }
  const updated = getAdminSpace(spaceId);
  if (!updated) throw new Error('空间不存在');
  return updated;
}

export const BUILTIN_SPACE_SLUGS = ['pro-events', 'oozora', 'hegong'] as const;
const SPACE_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CreateSpaceInput {
  title: string;
  slug: string;
  subtitle?: string;
  description?: string;
  isPublic?: boolean;
  allowRegister?: boolean;
  allowMemberUpload?: boolean;
}

/** 后台新建空间（仅管理员 API 调用）：校验名称/URL 标识并追加排序到末尾 */
export function createSpace(input: CreateSpaceInput): AdminSpaceRow {
  const db = getDb();
  const title = String(input.title ?? '').trim();
  if (!title) throw new Error('空间名称不能为空');
  if (title.length > 40) throw new Error('空间名称不能超过 40 个字符');
  const slug = String(input.slug ?? '').trim().toLowerCase();
  if (slug.length < 2 || slug.length > 40) throw new Error('URL 标识长度需为 2-40 个字符');
  if (!SPACE_SLUG_RE.test(slug)) throw new Error('URL 标识仅支持小写字母、数字与连字符，且不能以连字符开头或结尾');
  const dup = db.prepare('SELECT id FROM spaces WHERE lower(slug) = ?').get(slug) as { id: number } | undefined;
  if (dup) throw new Error('该 URL 标识已被其他空间使用');
  const rawSubtitle = String(input.subtitle ?? '').trim();
  if (rawSubtitle.length > 80) throw new Error('副标题不能超过 80 个字符');
  const rawDescription = String(input.description ?? '').trim();
  if (rawDescription.length > 500) throw new Error('空间描述不能超过 500 个字符');
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM spaces').get() as { m: number };
  const now = nowIso();
  const result = db
    .prepare(
      `INSERT INTO spaces (slug, title, subtitle, description, is_public, allow_register, allow_member_upload, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      slug,
      title,
      rawSubtitle,
      rawDescription,
      input.isPublic === false ? 0 : 1,
      input.allowRegister ? 1 : 0,
      input.allowMemberUpload === false ? 0 : 1,
      Number(maxOrder.m ?? 0) + 10,
      now,
      now,
    );
  const created = getAdminSpace(Number(result.lastInsertRowid));
  if (!created) throw new Error('创建空间失败');
  return created;
}

/**
 * 后台删除空间（不可恢复）：
 * - 内置空间不可删除；空间下还有普通牌集、个人牌集中还有牌局、或仍是成员主空间时拒绝删除；
 * - 允许删除空的个人牌集；成员关系一并移除。
 */
export function deleteSpace(spaceId: number): void {
  const db = getDb();
  const space = db.prepare('SELECT id, slug, title FROM spaces WHERE id = ?').get(spaceId) as
    | { id: number; slug: string; title: string }
    | undefined;
  if (!space) throw new Error('空间不存在');
  if ((BUILTIN_SPACE_SLUGS as readonly string[]).includes(space.slug)) {
    throw new Error('内置空间不能删除');
  }
  const nonPersonal = db
    .prepare('SELECT COUNT(*) AS n FROM collections WHERE space_id = ? AND is_personal = 0')
    .get(spaceId) as { n: number };
  if (Number(nonPersonal.n) > 0) {
    throw new Error(`该空间下还有 ${Number(nonPersonal.n)} 个牌集，请先在「牌集管理」删除或迁移这些牌集后再删除空间`);
  }
  const personalBoards = db
    .prepare(
      `SELECT COUNT(*) AS n FROM boards b JOIN collections c ON c.id = b.collection_id
       WHERE c.space_id = ? AND c.is_personal = 1`,
    )
    .get(spaceId) as { n: number };
  if (Number(personalBoards.n) > 0) {
    throw new Error(`该空间下的个人牌集还有 ${Number(personalBoards.n)} 副牌局，请先清空个人牌集内容后再删除空间`);
  }
  const primaryMembers = db
    .prepare('SELECT COUNT(*) AS n FROM space_members WHERE space_id = ? AND is_primary = 1')
    .get(spaceId) as { n: number };
  if (Number(primaryMembers.n) > 0) {
    throw new Error(`该空间是 ${Number(primaryMembers.n)} 位成员的主空间，请先在「用户管理」调整其主空间后再删除空间`);
  }
  withTransaction((tx) => {
    tx.prepare('DELETE FROM space_members WHERE space_id = ?').run(spaceId);
    tx.prepare('DELETE FROM collections WHERE space_id = ? AND is_personal = 1').run(spaceId);
    tx.prepare('DELETE FROM spaces WHERE id = ?').run(spaceId);
  });
}

export function addOrUpdateSpaceMember(spaceId: number, userId: number, role: SpaceRole): void {
  if (!isSpaceRole(role) || !SPACE_ROLES.includes(role)) throw new Error('成员角色不正确');
  const db = getDb();
  const space = db.prepare('SELECT id FROM spaces WHERE id = ?').get(spaceId) as { id: number } | undefined;
  if (!space) throw new Error('空间不存在');
  const user = getUserById(userId);
  if (!user) throw new Error('用户不存在');
  withTransaction((tx) => {
    const existing = tx.prepare('SELECT is_primary FROM space_members WHERE space_id = ? AND user_id = ?').get(spaceId, userId) as
      | { is_primary: number }
      | undefined;
    if (existing) {
      tx.prepare('UPDATE space_members SET role = ? WHERE space_id = ? AND user_id = ?').run(role, spaceId, userId);
    } else {
      const hasPrimary = tx.prepare('SELECT 1 AS ok FROM space_members WHERE user_id = ? AND is_primary = 1').get(userId);
      tx.prepare('INSERT INTO space_members (space_id, user_id, role, is_primary, created_at) VALUES (?, ?, ?, ?, ?)').run(
        spaceId,
        userId,
        role,
        hasPrimary ? 0 : 1,
        nowIso(),
      );
    }
    ensurePersonalCollectionForSpace(userId, spaceId);
  });
}

export function removeSpaceMember(spaceId: number, userId: number): void {
  getDb().prepare('DELETE FROM space_members WHERE space_id = ? AND user_id = ?').run(spaceId, userId);
}
