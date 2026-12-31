import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetDbCache } from '@/lib/server/db';
import {
  createSupporter,
  deleteSupporter,
  listAdminSupporters,
  listVisibleSupporters,
  updateSupporter,
} from '@/lib/server/supporters';

let dbFile = '';
const originalPath = process.env.DATABASE_PATH;

beforeEach(() => {
  dbFile = path.join(os.tmpdir(), `hayato-supporters-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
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

describe('supporters: 打赏墙', () => {
  it('默认内置两位打赏人且首页只展示可见项', () => {
    const visible = listVisibleSupporters();
    expect(visible.map((s) => s.displayName)).toEqual(['大师兄', '多变']);
    expect(visible[0]?.avatarUrl).toBe('/supporters/support-1.jpg');
    expect(visible.every((s) => s.badge === '打赏牌友')).toBe(true);
  });

  it('后台可新增、隐藏、编辑与删除打赏者', () => {
    const created = createSupporter({
      displayName: '  新牌友  ',
      avatarUrl: 'https://example.com/a.jpg',
      message: '支持一下',
      badge: '创始支持者',
      isVisible: false,
    });
    expect(created.displayName).toBe('新牌友');
    expect(created.isVisible).toBe(false);
    expect(listVisibleSupporters()).toHaveLength(2);
    expect(listAdminSupporters()).toHaveLength(3);

    const shown = updateSupporter(created.id, { isVisible: true, message: '已更新留言' });
    expect(shown.isVisible).toBe(true);
    expect(shown.message).toBe('已更新留言');
    expect(listVisibleSupporters()).toHaveLength(3);

    // 头像地址只允许站内路径或 http(s)
    const suspicious = updateSupporter(created.id, { avatarUrl: 'javascript:alert(1)' });
    expect(suspicious.avatarUrl).toBe('');

    deleteSupporter(created.id);
    expect(listAdminSupporters()).toHaveLength(2);
  });
});
