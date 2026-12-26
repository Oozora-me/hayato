import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** scrypt 参数：单次约 40~60ms，单机注册/登录场景足够安全且不拖慢接口 */
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;
const MAX_MEM = 64 * 1024 * 1024;

/** 生成密码哈希：scrypt$N$r$p$saltHex$hashHex */
export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const hash = scryptSync(password, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: MAX_MEM,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

/** 校验密码：解析参数后重新计算并恒定时间比较 */
export function verifyPassword(password: string, stored: string): boolean {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
  if (N <= 0 || r <= 0 || p <= 0 || N > 1 << 20) return false;
  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4]!, 'hex');
    expected = Buffer.from(parts[5]!, 'hex');
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;
  try {
    const actual = scryptSync(password, salt, expected.length, { N, r, p, maxmem: MAX_MEM });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

let dummyHash: string | null = null;

/** 未知账号时也做一次等价计算，降低通过响应时间枚举账号的风险 */
export function verifyPasswordDummy(password: string): void {
  if (!dummyHash) dummyHash = hashPassword('hayato-timing-guard');
  verifyPassword(password, dummyHash);
}

/** 密码强度校验：至少 8 位，包含字母和数字（允许符号） */
export function passwordProblem(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) return '密码至少 8 位';
  if (password.length > 72) return '密码请控制在 72 位以内';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return '密码需同时包含字母和数字';
  return null;
}
