'use client';

import { summarizeBoard, type BoardSummaryFields } from '@/lib/core/meta';
import { parsePbn } from '@/lib/core/pbn';
import { serializeBoard } from '@/lib/core/serialize';

export interface LocalBoard extends BoardSummaryFields {
  id: string;
  pbn: string;
  /** 手动标签 slug（本地牌库标签，仅保存在当前浏览器） */
  tags?: string[];
}

export interface LocalCollection {
  id: string;
  title: string;
  note: string;
  createdAt: number;
  updatedAt: number;
  sourceFiles: string[];
  boards: LocalBoard[];
}

// 仅浏览器本地牌库；只影响未上传的本机旧数据，不与服务端/云端牌集相关
const DB_NAME = 'hayato-local';
const STORE = 'collections';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持本地牌库存储'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本地牌库'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('本地存储写入失败'));
    tx.onabort = () => reject(tx.error ?? new Error('本地存储写入中止'));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('本地存储读取失败'));
  });
}

export function newLocalId(prefix = 'lc'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function listLocalCollections(): Promise<LocalCollection[]> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const rows = await requestResult(tx.objectStore(STORE).getAll() as IDBRequest<LocalCollection[]>);
  db.close();
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getLocalCollection(id: string): Promise<LocalCollection | null> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const row = await requestResult(tx.objectStore(STORE).get(id) as IDBRequest<LocalCollection | undefined>);
  db.close();
  return row ?? null;
}

export async function saveLocalCollection(collection: LocalCollection): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(collection);
  await txDone(tx);
  db.close();
}

export async function deleteLocalCollection(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(id);
  await txDone(tx);
  db.close();
}

export interface LocalImportFile {
  name: string;
  content: string;
}

export interface LocalImportResult {
  collection: LocalCollection;
  boardsImported: number;
  errors: string[];
  warnings: string[];
  filesWithBoards: string[];
}

function formatNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 把若干 PBN 文件（文本）解析并保存为一个本地牌集（存在浏览器 IndexedDB） */
export async function createLocalCollectionFromFiles(files: LocalImportFile[], titleOverride?: string): Promise<LocalImportResult> {
  const boards: LocalBoard[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const filesWithBoards: string[] = [];
  const sourceFiles: string[] = [];

  for (const file of files) {
    let parsed;
    try {
      parsed = parsePbn(file.content);
    } catch (error) {
      errors.push(`${file.name}：解析失败（${error instanceof Error ? error.message : String(error)}）`);
      continue;
    }
    if (parsed.boards.length === 0) {
      errors.push(`${file.name}：未解析到牌局`);
      continue;
    }
    filesWithBoards.push(file.name);
    sourceFiles.push(file.name);
    for (const diagnostic of parsed.diagnostics) {
      if (diagnostic.level === 'error') errors.push(`${file.name}：${diagnostic.message}`);
      else if (diagnostic.level === 'warn') warnings.push(`${file.name}：${diagnostic.message}`);
    }
    for (const board of parsed.boards) {
      boards.push({
        id: newLocalId('lb'),
        pbn: serializeBoard(board),
        ...summarizeBoard(board),
      });
    }
  }

  if (boards.length === 0) {
    throw new Error(errors[0] ?? '未能从这些文件中解析出任何牌局');
  }

  // 若只有一个文件且存在 Event 标签，用赛事名 + 日期作为默认标题
  let defaultTitle = `我的牌谱 · ${formatNow()}`;
  if (files.length === 1) {
    const first = parsePbn(files[0]!.content).boards[0];
    const event = first?.tags.Event?.trim();
    if (event) defaultTitle = `${event}${first?.tags.Date ? ` · ${first.tags.Date}` : ''}`;
    else defaultTitle = files[0]!.name.replace(/\.pbn$/i, '');
  }

  const now = Date.now();
  const collection: LocalCollection = {
    id: newLocalId('lc'),
    title: titleOverride?.trim() || defaultTitle,
    note: '',
    createdAt: now,
    updatedAt: now,
    sourceFiles,
    boards,
  };
  await saveLocalCollection(collection);
  return { collection, boardsImported: boards.length, errors, warnings, filesWithBoards };
}

/** 更新本地牌集中某一副牌（编辑保存后） */
export async function updateLocalBoard(collectionId: string, boardId: string, pbn: string): Promise<LocalCollection | null> {
  const collection = await getLocalCollection(collectionId);
  if (!collection) return null;
  const parsed = parsePbn(pbn);
  const board = parsed.boards[0];
  if (!board) throw new Error('PBN 内容不是有效的单副牌');
  const summary = summarizeBoard(board);
  const canonical = serializeBoard(board);
  let found = false;
  const next: LocalCollection = {
    ...collection,
    updatedAt: Date.now(),
    boards: collection.boards.map((b) => {
      if (b.id !== boardId) return b;
      found = true;
      return { id: b.id, pbn: canonical, ...summary, tags: b.tags };
    }),
  };
  if (!found) throw new Error('本地牌局不存在');
  await saveLocalCollection(next);
  return next;
}

/** 更新本地牌集中某一副牌的标签（仅保存在当前浏览器） */
export async function updateLocalBoardTags(collectionId: string, boardId: string, tags: string[]): Promise<LocalCollection | null> {
  const collection = await getLocalCollection(collectionId);
  if (!collection) return null;
  let found = false;
  const unique = [...new Set(tags.map((s) => String(s ?? '').trim()).filter(Boolean))];
  const next: LocalCollection = {
    ...collection,
    updatedAt: Date.now(),
    boards: collection.boards.map((b) => {
      if (b.id !== boardId) return b;
      found = true;
      return { ...b, tags: unique };
    }),
  };
  if (!found) throw new Error('本地牌局不存在');
  await saveLocalCollection(next);
  return next;
}
