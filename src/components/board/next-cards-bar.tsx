'use client';

import { useMemo } from 'react';
import { LoaderCircle, RotateCcw } from 'lucide-react';
import { RANK_LABEL, RED_SUITS, SUIT_SYMBOL, cardLabel } from '@/lib/core/cards';
import { DENOM_LABEL } from '@/lib/core/auction';
import { resolveContract } from '@/lib/core/board';
import { formatDelta, outcomeFromScore, type PlayLinePosition } from '@/lib/core/play-line';
import type { Board, Rank, Suit } from '@/lib/core/types';
import { useNextCards } from '@/lib/client/use-next-cards';

export interface BranchInfo {
  /** 从第几张（0 起）开始偏离实战记录 */
  from: number;
  /** 实战在此处打出的牌（没有记录则为 null） */
  recorded: string | null;
}

interface NextCandidatesPanelProps {
  board: Board;
  position: PlayLinePosition | null;
  /** 当前局面下实战记录（或原定记录）要出的下一张牌，用于标注「实战」 */
  recordedNextCard?: string | null;
  /** 是否在推演分支上 */
  exploring?: boolean;
  branch?: BranchInfo | null;
  onPick: (card: string) => void;
  onReset?: () => void;
}

/**
 * 双明手候选牌面板：直接嵌在牌桌中央，显示当前轮到谁出牌、
 * 当前墩已出的牌，以及每张合法候选牌的双明手结果（+n / = / −n）。
 * 点击任意候选牌即可沿该选择继续推演。
 */
export function NextCandidatesPanel({
  board,
  position,
  recordedNextCard = null,
  exploring = false,
  branch = null,
  onPick,
  onReset,
}: NextCandidatesPanelProps) {
  const resolved = resolveContract(board);
  const contract = resolved.contract;
  const declarer = resolved.declarer;
  const usable = Boolean(position && !position.allPlayed && contract && declarer && position.legal.length > 0);

  const { cards, status, error } = useNextCards(board, usable ? position : null);

  const contractText = contract
    ? `${contract.level}${DENOM_LABEL[contract.denom]}${contract.doubled === 2 ? 'XX' : contract.doubled === 1 ? 'X' : ''}`
    : '';

  const outcomes = useMemo(() => {
    const map = new Map<string, { declarerTricks: number; delta: number; target: number; best: boolean }>();
    if (!usable || !position || !cards || !contract || !declarer) return map;
    const scoreByCard = new Map(cards.map((c) => [c.card, c.score]));
    let bestScore: number | null = null;
    for (const card of position.legal) {
      const score = scoreByCard.get(card);
      if (score === undefined) continue;
      if (bestScore === null || score > bestScore) bestScore = score;
    }
    for (const card of position.legal) {
      const score = scoreByCard.get(card);
      if (score === undefined) continue;
      const o = outcomeFromScore(position, score, { level: contract.level, declarer });
      map.set(card, { ...o, best: bestScore !== null && score === bestScore });
    }
    return map;
  }, [usable, position, cards, contract, declarer]);

  if (!usable || !position || !contract || !declarer) return null;

  // 所有候选牌结果相同时不逐个标星（避免满屏 ★）
  const anyNotBest = position.legal.some((card) => {
    const o = outcomes.get(card);
    return o && !o.best;
  });
  const trickNo = Math.floor(position.count / 4) + 1;
  const cardInTrick = (position.count % 4) + 1;

  return (
    <div className={`bt-cand ${exploring ? 'is-exploring' : ''}`} aria-label="候选牌双明手推演">
      <div className="bt-cand-head">
        <span className="bt-cand-turn">
          <span className={`bt-cand-seat pos-${position.toPlay}`}>{position.toPlay}</span>
          轮到 {position.toPlay}
        </span>
        <span className="bt-cand-step">
          第 {trickNo} 墩 · 第 {cardInTrick} 张
          {status === 'solving' && <LoaderCircle size={11} className="inline animate-spin-slow" />}
        </span>
      </div>

      {position.trickCards.length > 0 && (
        <div className="bt-cand-trick" aria-label="当前墩已出的牌">
          {position.trickCards.map(({ seat, card }) => {
            const suit = card[0] as Suit;
            const rank = card[1] as Rank;
            const red = RED_SUITS.has(suit);
            return (
              <span key={seat} className={`bt-cand-tc ${red ? 'is-red' : ''}`} title={`${position.toPlay} 前的第 ${cardInTrick - position.trickCards.length} 张`}>
                <em>{seat}</em>
                {RANK_LABEL[rank]}
                {SUIT_SYMBOL[suit]}
              </span>
            );
          })}
        </div>
      )}

      <div className="bt-cand-sub">
        选一张牌看双明手结果（按 {contractText} 计）
      </div>

      {status === 'error' ? (
        <div className="bt-cand-error">双明手推演失败：{error ?? '未知错误'}</div>
      ) : (
        <div className="bt-cand-grid" role="group" aria-label={`${position.toPlay} 的合法候选牌及结果`}>
          {position.legal.map((card) => {
            const suit = card[0] as Suit;
            const rank = card[1] as Rank;
            const red = RED_SUITS.has(suit);
            const o = outcomes.get(card);
            const isRecorded = recordedNextCard === card;
            const delta = o?.delta;
            const deltaCls = delta === undefined ? 'is-pending' : delta > 0 ? 'is-up' : delta === 0 ? 'is-even' : 'is-down';
            const title = o
              ? `若 ${position.toPlay} 出 ${cardLabel(card)}：庄家方最终 ${o.declarerTricks} 墩（目标 ${o.target} 墩，${
                  delta === 0 ? '刚好做成' : (delta ?? 0) > 0 ? `超 ${delta} 墩` : `宕 ${-(delta ?? 0)} 墩`
                }）${o.best && anyNotBest ? ' · 出牌方双明手最优' : ''}`
              : `若 ${position.toPlay} 出 ${cardLabel(card)}`;
            return (
              <button
                key={card}
                type="button"
                onClick={() => onPick(card)}
                className={`cand-card bt-cand-btn ${red ? 'is-red' : 'is-black'} ${anyNotBest && o?.best ? 'is-best' : ''} ${isRecorded ? 'is-recorded' : ''}`}
                title={title}
              >
                <span className="cand-face">
                  {RANK_LABEL[rank]}
                  <span className="cand-suit">{SUIT_SYMBOL[suit]}</span>
                </span>
                <span className={`cand-delta ${deltaCls}`}>{o ? formatDelta(o.delta) : '···'}</span>
                {anyNotBest && o?.best && <span className="cand-star" aria-label="出牌方最优">★</span>}
                {isRecorded && <span className="cand-rec">实战</span>}
              </button>
            );
          })}
          {status === 'solving' && <span className="bt-cand-pending">双明手计算中…</span>}
        </div>
      )}

      {status === 'solving' && <div className="bt-cand-legend">双明手计算中，结果稍后出现…</div>}
      {status !== 'solving' && (
        <div className="bt-cand-legend">
          {branch && branch.from >= 0 ? (
            <span>
              从第 {branch.from + 1} 张起偏离实战{branch.recorded ? `（实战 ${cardLabel(branch.recorded)}）` : ''}
            </span>
          ) : (
            <span>
              <b className="is-up">+n</b> 超墩 · <b className="is-even">=</b> 刚好 · <b className="is-down">−n</b> 宕墩
              {anyNotBest ? ' · ★ 最优' : ''}
            </span>
          )}
          {exploring && onReset && (
            <button type="button" className="bt-cand-reset" onClick={onReset} title="回到实战记录的位置">
              <RotateCcw size={11} />
              回到实战
            </button>
          )}
        </div>
      )}
    </div>
  );
}

