import type { Seat } from '@/lib/core/types';

/**
 * sharp 是原生模块（Next/Turbopack 会把它拆成异步外部 chunk）；若在模块顶层静态 import，
 * 整个 vision 模块会变成异步初始化，导致路由里 `error instanceof VisionError` 拿到 undefined。
 * 因此只在真正需要裁剪时动态加载。
 */
type SharpFactory = typeof import('sharp').default;

async function loadSharp(): Promise<SharpFactory> {
  const mod = await import('sharp');
  return ((mod as unknown as { default?: SharpFactory }).default ?? (mod as unknown as SharpFactory));
}

export type HandCrops = Record<Seat, string>;

/**
 * 竖屏手机截图里常见的一种牌局布局：四家手牌不是四行文字，而是沿桌子四边摊开的一叠扑克牌
 * （上/下横排，左/右旋转 90°），尺寸很小且左右两家被屏幕边缘裁切。
 * 整图直接识别时视觉模型常把这些手牌读空；这里按四边裁出四张手牌并放大、把左右两家转正，
 * 再逐张让模型单独读，作为整图识别失败后的兜底。
 *
 * 只处理明显竖屏的截图（高/宽 >= 1.25），其他比例返回 null。
 */
export async function cropEdgeHands(image: string): Promise<HandCrops | null> {
  const match = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(image.trim());
  if (!match) return null;
  let buf: Buffer;
  try {
    buf = Buffer.from(match[1]!, 'base64');
  } catch {
    return null;
  }
  let width = 0;
  let height = 0;
  let sharp: SharpFactory;
  try {
    sharp = await loadSharp();
    const meta = await sharp(buf).metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;
  } catch {
    return null;
  }
  if (width < 240 || height < 480 || height / width < 1.25) return null;

  const crop = async (xl: number, xt: number, yl: number, yt: number, rotate: -90 | 0 | 90): Promise<string> => {
    const left = Math.min(Math.max(0, Math.round(width * xl)), width - 1);
    const top = Math.min(Math.max(0, Math.round(height * yl)), height - 1);
    const w = Math.max(1, Math.min(Math.round(width * (xt - xl)), width - left));
    const h = Math.max(1, Math.min(Math.round(height * (yt - yl)), height - top));
    // 先裁再转：sharp 的操作顺序固定为 rotate → extract，同一管道里 extract 会按旋转后的坐标系裁剪
    const extracted = await sharp(buf).extract({ left, top, width: w, height: h }).png().toBuffer();
    let pipeline = sharp(extracted);
    if (rotate !== 0) pipeline = pipeline.rotate(rotate);
    const out = await pipeline
      .resize({ width: 2000, withoutEnlargement: false, kernel: 'lanczos3' })
      .sharpen({ sigma: 0.8 })
      .png()
      .toBuffer();
    return `data:image/png;base64,${out.toString('base64')}`;
  };

  // 紧凑的四边裁剪（按常见竖屏桥牌 App 布局的比例）：只保留手牌本身，避开顶部状态栏、右下角悬浮按钮和左下角文字。
  // sharp 的 rotate(90) 为顺时针：左侧手牌逆时针转正（-90），右侧手牌顺时针转正（90）。
  const [N, S, W, E] = await Promise.all([
    crop(0.16, 0.84, 0.055, 0.19, 0),
    crop(0.16, 0.84, 0.84, 0.99, 0),
    crop(0, 0.15, 0.36, 0.675, -90),
    crop(0.85, 1, 0.36, 0.675, 90),
  ]);

  return { N, E, S, W };
}

/**
 * 裁剪竖屏截图中间的叫牌表区域并放大，供整图识别叫牌不合法时单独逐格读取。
 * 仅处理明显竖屏的截图（高/宽 >= 1.25），其他比例返回 null。
 */
export async function cropAuctionTable(image: string): Promise<string | null> {
  const match = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(image.trim());
  if (!match) return null;
  let buf: Buffer;
  try {
    buf = Buffer.from(match[1]!, 'base64');
  } catch {
    return null;
  }
  let width = 0;
  let height = 0;
  let sharp: SharpFactory;
  try {
    sharp = await loadSharp();
    const meta = await sharp(buf).metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;
  } catch {
    return null;
  }
  if (width < 240 || height < 480 || height / width < 1.25) return null;
  const left = Math.round(width * 0.16);
  const top = Math.round(height * 0.27);
  const w = Math.max(1, Math.round(width * 0.68));
  const h = Math.max(1, Math.round(height * 0.46));
  const extracted = await sharp(buf).extract({ left, top, width: Math.min(w, width - left), height: Math.min(h, height - top) }).png().toBuffer();
  const out = await sharp(extracted).resize({ width: 1600, withoutEnlargement: false, kernel: 'lanczos3' }).png().toBuffer();
  return `data:image/png;base64,${out.toString('base64')}`;
}
