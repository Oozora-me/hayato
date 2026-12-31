import type { SystemDoc } from './types';
import twoOverOne from '../systems/two-over-one-gf.json';
import { normalizeSystemDoc } from './system';

export const BUILTIN_SYSTEMS: readonly SystemDoc[] = [normalizeSystemDoc(twoOverOne)];
export const BUILTIN_SYSTEM_MAP: Record<string, SystemDoc> = Object.fromEntries(BUILTIN_SYSTEMS.map((d) => [d.id, d]));
