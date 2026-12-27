import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { databasePath, getDb, nowIso } from './db';

export interface Supporter {
  id: number;
  displayName: string;
  avatarUrl: string;
  message: string;
  badge: string;
  amountLabel: string;
  isVisible: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SupporterInput {
  displayName?: string;
  avatarUrl?: string;
  message?: string;
  badge?: string;
  amountLabel?: string;
  isVisible?: boolean;
  sortOrder?: number;
}

interface RawSupporterRow {
  id: number;
  display_name: string;
  avatar_url: string;
  message: string;
  badge: string;
  amount_label: string;
  is_visible: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function mapSupporter(row: RawSupporterRow): Supporter {
  return {
    id: row.id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url ?? '',
    message: row.message ?? '',
    badge: row.badge ?? '',
    amountLabel: row.amount_label ?? '',
    isVisible: Boolean(row.is_visible),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function normalizeAvatarUrl(value: unknown): string {
  const url = cleanText(value, 500);
  if (!url) return '';
  if (url.startsWith('/supporters/') || url.startsWith('/api/supporters/avatar/')) return url;
  if (/^https?:\/\//i.test(url)) return url;
  return '';
}

export function listVisibleSupporters(): Supporter[] {
  const rows = getDb()
    .prepare('SELECT * FROM supporters WHERE is_visible = 1 ORDER BY sort_order ASC, id ASC')
    .all() as unknown as RawSupporterRow[];
  return rows.map(mapSupporter);
}

export function listAdminSupporters(): Supporter[] {
  const rows = getDb().prepare('SELECT * FROM supporters ORDER BY sort_order ASC, id ASC').all() as unknown as RawSupporterRow[];
  return rows.map(mapSupporter);
}

export function createSupporter(input: SupporterInput): Supporter {
  const displayName = cleanText(input.displayName, 30);
  if (!displayName) throw new Error('显示名称不能为空');
  const db = getDb();
  const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM supporters').get() as { m: number };
  const now = nowIso();
  const res = db
    .prepare(
      `INSERT INTO supporters (display_name, avatar_url, message, badge, amount_label, is_visible, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      displayName,
      normalizeAvatarUrl(input.avatarUrl),
      cleanText(input.message, 120),
      cleanText(input.badge, 20) || '赞赏牌友',
      cleanText(input.amountLabel, 20),
      input.isVisible === false ? 0 : 1,
      Number.isFinite(Number(input.sortOrder)) ? Math.trunc(Number(input.sortOrder)) : Number(max.m ?? 0) + 10,
      now,
      now,
    );
  const created = db.prepare('SELECT * FROM supporters WHERE id = ?').get(Number(res.lastInsertRowid)) as unknown as RawSupporterRow;
  return mapSupporter(created);
}

export function updateSupporter(id: number, patch: SupporterInput): Supporter {
  const db = getDb();
  const current = db.prepare('SELECT * FROM supporters WHERE id = ?').get(id) as unknown as RawSupporterRow | undefined;
  if (!current) throw new Error('赞赏者不存在');
  const displayName = patch.displayName === undefined ? current.display_name : cleanText(patch.displayName, 30);
  if (!displayName) throw new Error('显示名称不能为空');
  const avatarUrl = patch.avatarUrl === undefined ? current.avatar_url : normalizeAvatarUrl(patch.avatarUrl);
  const message = patch.message === undefined ? current.message : cleanText(patch.message, 120);
  const badge = patch.badge === undefined ? current.badge : cleanText(patch.badge, 20) || '赞赏牌友';
  const amountLabel = patch.amountLabel === undefined ? current.amount_label : cleanText(patch.amountLabel, 20);
  const isVisible = patch.isVisible === undefined ? Boolean(current.is_visible) : Boolean(patch.isVisible);
  const sortOrder =
    patch.sortOrder === undefined || !Number.isFinite(Number(patch.sortOrder))
      ? Number(current.sort_order ?? 0)
      : Math.trunc(Number(patch.sortOrder));
  db.prepare(
    `UPDATE supporters SET display_name = ?, avatar_url = ?, message = ?, badge = ?, amount_label = ?, is_visible = ?, sort_order = ?, updated_at = ? WHERE id = ?`,
  ).run(displayName, avatarUrl, message, badge, amountLabel, isVisible ? 1 : 0, sortOrder, nowIso(), id);
  const updated = db.prepare('SELECT * FROM supporters WHERE id = ?').get(id) as unknown as RawSupporterRow;
  return mapSupporter(updated);
}

export function deleteSupporter(id: number): void {
  const res = getDb().prepare('DELETE FROM supporters WHERE id = ?').run(id);
  if (Number(res.changes) === 0) throw new Error('赞赏者不存在');
}

export function supporterUploadsDir(): string {
  return path.join(path.dirname(databasePath()), 'uploads', 'supporters');
}

/** 上传并压缩赞赏墙头像（正方形 JPEG），返回可访问 URL */
export async function saveSupporterAvatar(dataUrl: string): Promise<string> {
  const match = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) throw new Error('请上传 PNG / JPG / WebP 图片');
  const buffer = Buffer.from(match[2]!.replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) throw new Error('图片内容为空');
  if (buffer.length > 6 * 1024 * 1024) throw new Error('图片不能超过 6MB');
  const dir = supporterUploadsDir();
  fs.mkdirSync(dir, { recursive: true });
  const name = `s-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}.jpg`;
  await sharp(buffer)
    .rotate()
    .resize(240, 240, { fit: 'cover', position: 'attention' })
    .jpeg({ quality: 85 })
    .toFile(path.join(dir, name));
  return `/api/supporters/avatar/${name}`;
}
