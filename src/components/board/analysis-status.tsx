'use client';

import { EyeOff, LoaderCircle, Sparkles, TriangleAlert } from 'lucide-react';
import type { NextCardsState } from '@/lib/client/use-next-cards';

interface AnalysisStatusProps {
  status: NextCardsState['status'];
  error?: string | null;
  exploring?: boolean;
  /** 尚未录入叫牌定约：可出牌推演但不标注结果 */
  noContract?: boolean;
  /** 有手牌被遮挡：即使分析模式开启也隐藏双明手结果 */
  masked?: boolean;
}

/** 分析模式：牌桌下方的一行状态提示（求解中 / 失败 / 说明） */
export function AnalysisStatus({ status, error = null, exploring = false, noContract = false, masked = false }: AnalysisStatusProps) {
  if (masked) {
    return (
      <div className="flex items-center gap-1.5 px-1 text-[12px] text-muted">
        <EyeOff size={13} className="shrink-0 text-gold" />
        <span className="truncate">手牌遮挡中：已隐藏双明手结果，取消遮挡后自动恢复</span>
      </div>
    );
  }
  const solving = status === 'solving';
  const failed = status === 'error';
  let text: string;
  if (solving) text = '正在计算每张牌的双明手结果…';
  else if (failed) text = `双明手分析失败：${error ?? '未知错误'}`;
  else if (noContract) text = '这副牌还没录入叫牌定约：点击手牌可直接推演出牌，录入定约后才会标注每张牌的双明手结果';
  else if (exploring) text = '正在按所选出牌推演双明手结果（切到实战模式可回到实战记录）';
  else return null;

  return (
    <div className="flex items-center gap-1.5 px-1 text-[12px] text-muted">
      {solving ? (
        <LoaderCircle size={13} className="shrink-0 animate-spin-slow text-gold" />
      ) : failed ? (
        <TriangleAlert size={13} className="shrink-0 text-danger" />
      ) : (
        <Sparkles size={13} className="shrink-0 text-gold" />
      )}
      <span className={`truncate ${failed ? 'text-danger' : ''}`}>{text}</span>
    </div>
  );
}
