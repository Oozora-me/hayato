import { getDb } from './db';

/** 当前访问者：匿名、普通登录用户或站点管理员（含旧版管理员密码会话） */
export interface Viewer {
  userId: number | null;
  isAdmin: boolean;
}

export const ANONYMOUS_VIEWER: Viewer = { userId: null, isAdmin: false };
export const ADMIN_VIEWER: Viewer = { userId: null, isAdmin: true };

export type SpaceRole = 'owner' | 'editor' | 'viewer';
export const SPACE_ROLES: SpaceRole[] = ['owner', 'editor', 'viewer'];
const ROLE_RANK: Record<SpaceRole, number> = { viewer: 1, editor: 2, owner: 3 };

export function normalizeViewer(viewer?: Viewer | null): Viewer {
  return viewer ?? ANONYMOUS_VIEWER;
}

export function isSpaceRole(value: unknown): value is SpaceRole {
  return value === 'owner' || value === 'editor' || value === 'viewer';
}

export interface MembershipRow {
  spaceId: number;
  role: SpaceRole;
  isPrimary: boolean;
  createdAt: string;
}

/** 查询某用户在指定空间的成员角色（非成员返回 null） */
export function getSpaceRole(spaceId: number | null | undefined, userId: number | null | undefined): SpaceRole | null {
  if (spaceId === null || spaceId === undefined || userId === null || userId === undefined) return null;
  const row = getDb()
    .prepare('SELECT role FROM space_members WHERE space_id = ? AND user_id = ?')
    .get(spaceId, userId) as { role: string } | undefined;
  if (!row) return null;
  return isSpaceRole(row.role) ? row.role : 'viewer';
}

export function isSpaceMember(spaceId: number | null | undefined, userId: number | null | undefined): boolean {
  return getSpaceRole(spaceId, userId) !== null;
}

/** 某用户加入的所有空间 id（用于列表过滤，一次查询） */
export function memberSpaceIds(userId: number | null | undefined): Set<number> {
  if (userId === null || userId === undefined) return new Set();
  const rows = getDb()
    .prepare('SELECT space_id FROM space_members WHERE user_id = ?')
    .all(userId) as unknown as { space_id: number }[];
  return new Set(rows.map((r) => Number(r.space_id)));
}

export function hasSpaceRole(
  spaceId: number | null | undefined,
  viewer: Viewer | null | undefined,
  minRole: SpaceRole = 'viewer',
): boolean {
  const v = normalizeViewer(viewer);
  if (v.isAdmin) return true;
  const role = getSpaceRole(spaceId, v.userId);
  if (!role) return false;
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

export interface SpaceVisibility {
  id: number;
  isPublic: boolean;
}

/**
 * 空间可见性：
 * - 公开空间所有人可见；
 * - 私密空间仅站点管理员与空间成员可见。
 */
export function canViewSpace(space: SpaceVisibility, viewer?: Viewer | null): boolean {
  const v = normalizeViewer(viewer);
  if (v.isAdmin) return true;
  if (space.isPublic) return true;
  return isSpaceMember(space.id, v.userId);
}

export interface CollectionVisibility {
  spaceId: number | null;
  spacePublic?: boolean;
  isPublic: boolean;
  isPersonal?: boolean;
  ownerUserId?: number | null;
}

/**
 * 牌集可见性：
 * - 站点管理员全部可见；
 * - 个人牌集：公开时等同公开内容（仍受所属空间可见性约束），私密时仅本人 + 站点管理员；
 * - 普通牌集：公开空间内的公开牌集所有人可见；空间成员可读空间内非公开牌集；私密空间仅成员可见。
 */
export function canViewCollection(collection: CollectionVisibility, viewer?: Viewer | null): boolean {
  const v = normalizeViewer(viewer);
  if (v.isAdmin) return true;
  const owner = collection.ownerUserId ?? null;
  const personal = Boolean(collection.isPersonal);
  if (personal && owner !== null && v.userId !== null && owner === v.userId) return true;
  if (!collection.isPublic) {
    if (personal) return false;
    return isSpaceMember(collection.spaceId, v.userId);
  }
  const spacePublic = collection.spacePublic === undefined ? true : collection.spacePublic;
  if (spacePublic) return true;
  if (personal) return isSpaceMember(collection.spaceId, v.userId);
  return isSpaceMember(collection.spaceId, v.userId);
}

/** 是否可编辑/维护该牌集内容（非个人牌集需要空间 owner/editor；个人牌集仅本人或管理员） */
export function canEditCollection(collection: CollectionVisibility, viewer?: Viewer | null): boolean {
  const v = normalizeViewer(viewer);
  if (v.isAdmin) return true;
  if (collection.isPersonal) {
    return collection.ownerUserId !== null && collection.ownerUserId !== undefined && collection.ownerUserId === v.userId;
  }
  return hasSpaceRole(collection.spaceId, v, 'editor');
}

/** 是否可上传牌局到该牌集（需结合空间 allow_member_upload 判断） */
export function canUploadToCollection(
  collection: CollectionVisibility & { allowUpload?: boolean },
  viewer?: Viewer | null,
  spaceAllowMemberUpload = false,
): boolean {
  const v = normalizeViewer(viewer);
  if (v.isAdmin) return Boolean(collection.allowUpload);
  if (collection.isPersonal) {
    if (!collection.ownerUserId || v.userId === null || collection.ownerUserId !== v.userId) return false;
    if (!spaceAllowMemberUpload) return false;
    return isSpaceMember(collection.spaceId, v.userId);
  }
  if (!collection.allowUpload) return false;
  return hasSpaceRole(collection.spaceId, v, 'editor');
}
