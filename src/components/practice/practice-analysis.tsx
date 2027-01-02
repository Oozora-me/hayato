'use client';

import { useMemo, useState } from 'react';
import { ArrowLeft, RotateCcw, X } from 'lucide-react';
import { BridgeTable, type TableTrick } from '@/components/board/bridge-table';
import { useCandidateResults } from '@/lib/client/use-candidate-results';
import {
  applyAssumedContract, assumedContractLabel, type AssumedContract,
} from '@/lib/core/assumed-contract';
import { buildPlayLine, playSeats } from '@/lib/core/play-line';
import { resolveContract } from '@/lib/core/board';
import type { Board, Seat } from '@/lib/core/types';

interface Props {
  board: Board;
  initialContract: AssumedContract | null;
  onClose: () => void;
}

/**
 * 练习场双明手分析模式：复用牌局工作台的 BridgeTable + 候选牌双明手徽标，
 * 点击双明手墩数格子后以该假设定约从首攻开始逐张推演。
 */
export default function PracticeAnalysis({ board, initialContract, onClose }: Props) {
  const [assumed, setAssumed] = useState<AssumedContract | null>(initialContract);
  const [line, setLine] = useState<string[]>([]);

  const analysisBoard = useMemo(() => applyAssumedContract(board, assumed), [board, assumed]);
  const resolved = resolveContract(analysisBoard);
  const position = useMemo(() => buildPlayLine(analysisBoard, line), [analysisBoard, line]);
  const candidatesEnabled = Boolean(resolved.contract && resolved.declarer && !position.allPlayed && position.legal.length > 0);
  const candidateState = useCandidateResults(analysisBoard, position, candidatesEnabled);

  const tableBoard = useMemo<Board>(() => {
    if (line.length === 0) return analysisBoard;
    const trump = resolved.contract?.denom ?? null;
    const seats = playSeats(line, analysisBoard.playStart, trump);
    const removed = new Set<string>();
    line.forEach((card, i) => {
      const seat = seats[i];
      if (seat) removed.add(`${seat}:${card}`);
    });
    const deal = { ...analysisBoard.deal };
    for (const seat of ['N', 'E', 'S', 'W'] as Seat[]) {
      const hand = analysisBoard.deal[seat];
      const next = { S: [], H: [], D: [], C: [] } as unknown as Board['deal'][Seat];
      for (const suit of ['S', 'H', 'D', 'C'] as const) {
        next[suit] = hand[suit].filter((rank) => !removed.has(`${seat}:${suit}${rank}`));
      }
      deal[seat] = next;
    }
    return { ...analysisBoard, deal };
  }, [analysisBoard, line, resolved.contract]);

  const trick = useMemo<TableTrick | null>(() => {
    if (line.length === 0) return null;
    const trickStart = Math.floor((line.length - 1) / 4) * 4;
    const trump = resolved.contract?.denom ?? null;
    const seats = playSeats(line, analysisBoard.playStart, trump);
    const cards: TableTrick['cards'] = [];
    for (let i = trickStart; i < line.length; i += 1) {
      const seat = seats[i];
      const card = line[i];
      if (seat && card) cards.push({ seat, card });
    }
    if (cards.length === 0) return null;
    return {
      cards,
      trickNo: Math.floor((line.length - 1) / 4) + 1,
      totalTricks: 13,
      leader: seats[trickStart] ?? analysisBoard.playStart,
    };
  }, [analysisBoard.playStart, line, resolved.contract]);

  const pickCard = (seat: Seat, card: string) => {
    if (position.allPlayed || seat !== position.toPlay) return;
    if (!position.legal.includes(card)) return;
    setLine((prev) => [...prev, card]);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-3 sm:p-6" data-testid="practice-analysis-modal">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <div className="eyebrow">双明手分析模式</div>
            <div className="mt-0.5 truncate text-sm text-ink-2">
              {resolved.contract
                ? `假设定约 ${assumedContractLabel({ level: resolved.contract.level, denom: resolved.contract.denom, declarer: resolved.declarer! })} · ${resolved.declarer} 主打 · 首攻 ${analysisBoard.playStart}`
                : '请先从双明手表格选择定约'}
              {position.allPlayed ? ' · 13 墩已出完' : ` · 已出 ${line.length}/52 张`}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className="btn btn-surface btn-sm"
              onClick={() => setLine((prev) => prev.slice(0, -1))}
              disabled={line.length === 0}
            >
              <ArrowLeft size={14} /> 上一张
            </button>
            <button type="button" className="btn btn-surface btn-sm" onClick={() => setLine([])} disabled={line.length === 0}>
              <RotateCcw size={14} /> 重来
            </button>
            <button type="button" className="btn-icon-bordered h-8 w-8" onClick={onClose} aria-label="关闭分析模式" data-testid="practice-analysis-close">
              <X size={15} />
            </button>
          </div>
        </div>
        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <BridgeTable
              board={tableBoard}
              trick={trick}
              activeSeat={candidatesEnabled ? position.toPlay : null}
              playableCards={candidatesEnabled ? position.legal : null}
              candidates={candidatesEnabled ? candidateState.results : null}
              candidatesPending={candidateState.status === 'solving'}
              candidateCards={candidatesEnabled ? position.legal : null}
              onPickCard={pickCard}
            />
            <p className="mt-2 text-[11.5px] text-ink-3">
              点击高亮手牌逐张推演；每张牌上的徽标是该牌的双明手结果（+n 超墩 / = 刚好 / −n 宕）。
              {candidateState.status === 'error' ? ` 求解失败：${candidateState.error ?? '未知错误'}` : ''}
            </p>
          </div>
          <aside className="space-y-3 lg:col-span-4">
            <div className="rounded-xl border border-line bg-surface-2/50 p-3 text-[12px] leading-relaxed text-ink-2">
              <div className="font-medium text-ink">怎样切换假设定约？</div>
              <p className="mt-1">关闭本窗口后，在右侧「双明手」表格里点击任意墩数格子，即可按该定约（精确墩数换算）重新进入分析模式。</p>
              <p className="mt-1.5">表格中：行是将牌，列是庄家。例如 3NT / NS 的 11 墩 → 5NT 由 NS 主打 +2。</p>
            </div>
            <div className="rounded-xl border border-line p-3 text-[12px] leading-relaxed text-ink-2">
              <div className="font-medium text-ink">当前局面</div>
              <div className="mt-1">轮到 {position.toPlay} 出牌 · 合法牌 {position.legal.length} 张</div>
              <div>已完成 {position.completedTricks} 墩 · 庄家方已赢 {position.declarerTricksSoFar} 墩</div>
              {line.length > 0 && (
                <button type="button" className="mt-2 text-primary underline underline-offset-2" onClick={() => setLine([])}>
                  回到首攻
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
