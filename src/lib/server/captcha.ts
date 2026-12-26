import { createHash, randomBytes, randomInt } from 'node:crypto';

export const CAPTCHA_TTL_MS = 5 * 60 * 1000;
const MAX_CAPTCHA_ENTRIES = 5000;

interface CaptchaRecord {
  answerHash: string;
  expiresAt: number;
}

const store = new Map<string, CaptchaRecord>();

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function sweep(now: number): void {
  for (const [key, value] of store) {
    if (value.expiresAt <= now) store.delete(key);
  }
  // 防止极端情况下 Map 无限增长：淘汰最早插入的记录
  while (store.size > MAX_CAPTCHA_ENTRIES) {
    const first = store.keys().next().value;
    if (first === undefined) break;
    store.delete(first);
  }
}

function randomColor(min: number, max: number): string {
  const c = () => randomInt(min, max + 1);
  return `rgb(${c()},${c()},${c()})`;
}

/** 生成 SVG 算式验证码（零依赖）；答案只保存哈希，一次性校验后即失效 */
export function createCaptcha(now = Date.now()): { id: string; svg: string; expiresIn: number } {
  sweep(now);
  const a = randomInt(2, 10);
  const b = randomInt(1, 10);
  const usePlus = a + b <= 18 && (randomInt(0, 2) === 0 || a <= b);
  const left = usePlus ? a : Math.max(a, b);
  const right = usePlus ? b : Math.min(a, b);
  const answer = usePlus ? left + right : left - right;
  const op = usePlus ? '+' : '−';
  const id = randomBytes(16).toString('hex');
  store.set(id, { answerHash: sha256(`${id}:${answer}`), expiresAt: now + CAPTCHA_TTL_MS });

  const chars = `${left}${op}${right}=?`;
  const colors = ['#0a5a43', '#1c4b7a', '#8d5c1d', '#7a2d2d', '#2f5d50'];
  const width = 132;
  const height = 46;
  const step = 19;
  const startX = 10;
  const jitter = Array.from({ length: chars.length }, () => ({
    y: randomInt(29, 37),
    rot: randomInt(-14, 15),
    size: randomInt(20, 25),
    color: colors[randomInt(0, colors.length - 1)]!,
  }));

  const charEls = chars
    .split('')
    .map((ch, i) => {
      const j = jitter[i]!;
      const x = startX + i * step;
      return `<text x="${x}" y="${j.y}" transform="rotate(${j.rot} ${x + 6} ${j.y - 8})" font-family="ui-monospace,Menlo,monospace" font-size="${j.size}" font-weight="700" fill="${j.color}">${ch}</text>`;
    })
    .join('');

  const lines = Array.from({ length: 4 }, () => {
    const x1 = randomInt(0, width);
    const y1 = randomInt(0, height);
    const x2 = randomInt(0, width);
    const y2 = randomInt(0, height);
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${randomColor(110, 190)}" stroke-width="${randomInt(1, 2)}" opacity="0.55"/>`;
  }).join('');

  const dots = Array.from({ length: 12 }, () => (
    `<circle cx="${randomInt(3, width - 3)}" cy="${randomInt(3, height - 3)}" r="${randomInt(1, 2)}" fill="${randomColor(90, 170)}" opacity="0.5"/>`
  )).join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="图形验证码：请计算算式结果">`
    + `<rect width="${width}" height="${height}" rx="10" fill="#f4efe2"/>`
    + `<g>${dots}${lines}</g>${charEls}</svg>`;
  return { id, svg, expiresIn: Math.floor(CAPTCHA_TTL_MS / 1000) };
}

/** 校验并消费验证码（一次性）；与生成时使用相同的规范化规则 */
export function verifyCaptcha(id: string | undefined | null, answer: string | undefined | null, now = Date.now()): boolean {
  if (!id || !answer) return false;
  const record = store.get(id);
  if (!record) return false;
  store.delete(id);
  if (record.expiresAt <= now) return false;
  const normalized = String(answer).trim().replace(/\s+/g, '');
  if (!/^-?\d+$/.test(normalized)) return false;
  return sha256(`${id}:${Number(normalized)}`) === record.answerHash;
}

/** 仅测试用：清空内存中的验证码 */
export function resetCaptchasForTest(): void {
  store.clear();
}
