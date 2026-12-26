import { describe, expect, it } from 'vitest';
import { CAPTCHA_TTL_MS, createCaptcha, resetCaptchasForTest, verifyCaptcha } from '@/lib/server/captcha';
import { hashPassword, passwordProblem, verifyPassword } from '@/lib/server/passwords';

function solveSvg(svg: string): string {
  const text = svg.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
  const m = /(\d+)([+−-])(\d+)=\?/.exec(text);
  if (!m) throw new Error(`无法解析验证码：${text}`);
  const left = Number(m[1]);
  const right = Number(m[3]);
  return String(m[2] === '+' ? left + right : left - right);
}

describe('passwords: scrypt 密码哈希', () => {
  it('哈希带盐且可正确校验，错误密码无法通过', () => {
    const hash = hashPassword('Bridge1234');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(hash).not.toContain('Bridge1234');
    expect(verifyPassword('Bridge1234', hash)).toBe(true);
    expect(verifyPassword('Bridge12345', hash)).toBe(false);
    expect(verifyPassword('Bridge1234', 'bad-format')).toBe(false);
    expect(hashPassword('Bridge1234')).not.toBe(hash);
  });

  it('密码强度校验要求 8 位且同时含字母与数字', () => {
    expect(passwordProblem('short1')).toContain('8');
    expect(passwordProblem('12345678')).toContain('字母');
    expect(passwordProblem('abcdefgh')).toContain('数字');
    expect(passwordProblem('Bridge1234')).toBeNull();
  });
});

describe('captcha: SVG 算式验证码', () => {
  it('生成可读算式，回答正确时一次性消费，二次校验失败', () => {
    resetCaptchasForTest();
    const c = createCaptcha(1_000_000);
    expect(c.svg).toContain('<svg');
    const answer = solveSvg(c.svg);
    expect(verifyCaptcha(c.id, answer, 1_000_000 + 1000)).toBe(true);
    expect(verifyCaptcha(c.id, answer, 1_000_000 + 1000)).toBe(false);
  });

  it('过期、错误答案与未知 id 均不能通过', () => {
    resetCaptchasForTest();
    const c = createCaptcha(2_000_000);
    const answer = solveSvg(c.svg);
    expect(verifyCaptcha(c.id, String(Number(answer) + 1), 2_000_000 + 100)).toBe(false);
    expect(verifyCaptcha('nope', answer, 2_000_000 + 100)).toBe(false);
    const c2 = createCaptcha(3_000_000);
    const answer2 = solveSvg(c2.svg);
    expect(verifyCaptcha(c2.id, answer2, 3_000_000 + CAPTCHA_TTL_MS + 1)).toBe(false);
  });
});
