'use client';

import { LoaderCircle, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { cardLabel } from '@/lib/core/cards';
import type { NextCardsState } from '@/lib/client/use-next-cards';

export interface BranchInfo {
  /** 从第几张（0 起）开始偏离实战记录 */
  from: number;
  /** 实战在此处打出的牌（没有记录则为 null） */
  recorded: string | null;
}

interface AnalysisStatusProps {
  status: NextCardsState['status'];
  error?: string | null;
  exploring?: boolean;
  branch?: BranchInfo | null;
  /** 尚未录入叫牌定约：可出牌推演但不标注结果 */
  noContract?: boolean;
  onReset?: () => void;
}

/** 分析模式：牌桌下方的一行状态提示（求解中 / 偏离实战 / 回到实战） */
export function AnalysisStatus({ status, error = null, exploring = false, branch = null, noContract = false, onReset }: AnalysisStatusProps) {
  const solving = status === 'solving';
  const failed = status === 'error';
  let text: string;
  if (solving) text = '正在计算每张牌的双明手结果…';
  else if (failed) text = `双明手分析失败：${error ?? '未知错误'}`;
  else if (noContract) text = '这副牌还没录入叫牌定约：点击手牌可直接推演出牌，录入定约后才会标注每张牌的双明手结果';
  else if (branch && branch.from >= 0)
    text = `已偏离实战记录（第 ${branch.from + 1} 张起${branch.recorded ? `，实战 ${cardLabel(branch.recorded)}` : ''}）`;
  else if (exploring) text = '正在按所选出牌推演双明手结果';
  else text = '分析模式：手牌上标出了每张可出牌的双明手结果，点击手牌即可推演';

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-[12px] text-muted">
      <span className="inline-flex min-w-0 items-center gap-1.5">
        {solving ? (
          <LoaderCircle size={13} className="shrink-0 animate-spin-slow text-gold" />
        ) : failed ? (
          <TriangleAlert size={13} className="shrink-0 text-danger" />
        ) : (
          <Sparkles size={13} className="shrink-0 text-gold" />
        )}
        <span className={`truncate ${failed ? 'text-danger' : ''}`}>{text}</span>
      </span>
      {exploring && onReset && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gold/45 bg-gold-soft/60 px-2.5 py-1 text-[11.5px] font-medium text-gold transition-colors hover:bg-gold-soft"
          title="回到实战记录的位置"
        >
          <RotateCcw size={11} />
          回到实战
        </button>
      )}
    </div>
  );
}
