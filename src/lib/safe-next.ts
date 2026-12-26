/** 仅允许站内相对路径，避免登录/注册后的开放重定向 */
export function safeNextPath(input: unknown, fallback = '/'): string {
  if (typeof input !== 'string') return fallback;
  const value = input.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  if (/[\r\n]/.test(value)) return fallback;
  return value;
}
