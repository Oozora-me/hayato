import { parse, stringify } from 'yaml';
import { normalizeSystemDoc } from './system';
import type { SystemDoc } from './types';
import { SystemFormatError } from './types';

export function normalizeInput(input: unknown): SystemDoc {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const obj = input as Record<string, unknown>;
    if ((!Array.isArray(obj.trees) || obj.trees.length === 0) && Array.isArray(obj.states)) {
      const wrapped = { ...obj, trees: [{ id: 'main', states: obj.states }] };
      delete (wrapped as Record<string, unknown>).states;
      return normalizeSystemDoc(wrapped);
    }
  }
  return normalizeSystemDoc(input);
}

export function importJson(text: string): SystemDoc {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new SystemFormatError(`JSON 解析失败：${error instanceof Error ? error.message : String(error)}`);
  }
  return normalizeInput(parsed);
}

export function exportJson(doc: SystemDoc): string {
  return JSON.stringify(normalizeSystemDoc(doc), null, 2);
}

export function importYaml(text: string): SystemDoc {
  let parsed: unknown;
  try {
    parsed = parse(text);
  } catch (error) {
    throw new SystemFormatError(`YAML 解析失败：${error instanceof Error ? error.message : String(error)}`);
  }
  return normalizeInput(parsed);
}

export function exportYaml(doc: SystemDoc): string {
  return stringify(normalizeSystemDoc(doc));
}
