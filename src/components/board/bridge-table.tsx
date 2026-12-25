'use client';

import { useEffect, useRef } from 'react';
import {
  SEATS,
  SUITS,
  SUIT_SYMBOL,
  RED_SUITS,
  RANK_LABEL,
  RANKS,
  countHcp,
  handCount,
  sortSuitRanks,
  SEAT_ENGLISH,
} from '@/lib/core/cards';
import { EyeOff } from 'lucide-react';
import { DENOM_LABEL } from '@/lib/core/auction';
import {
  boardNumberOf,
  dealerOf,
  playersOf,
  resolveContract,
  resolveResult,
  resolveScore,
  vulnerabilityOf,
} from '@/lib/core/board';
import { formatNsScore } from '@/lib/core/scoring';
import { formatDelta } from '@/lib/core/play-line';
import { HandMaskMenu } from './hand-mask-menu';
import type { CandidateResult } from '@/lib/client/use-candidate-results';
import type { Board, Rank, Seat, Suit, Vulnerability } from '@/lib/core/types';

export interface TableTrick {
  cards: { seat: Seat; card: string }[];
  trickNo: number;
  totalTricks: number;
  leader: Seat;
}

interface BridgeTableProps {
  board: Board;
  trick?: TableTrick | null;
  /** 当前轮到出牌的座位（仅该座位可点击） */
  activeSeat?: Seat | null;
  /** 当前可点击打出的牌（如 "S9"） */
  playableCards?: string[] | null;
  /** 实战模式：高亮记录中的下一张牌 */
  hintCard?: string | null;
  /** 点击手牌（seat + 牌张） */
  onPickCard?: (seat: Seat, card: string) => void;
  /** 分析模式：轮到出牌者的每张合法牌双明手结果（card -> 结果） */
  candidates?: Map<string, CandidateResult> | null;
  /** 分析模式：双明手结果仍在计算中（手牌徽标显示占位） */
  candidatesPending?: boolean;
  /** 显示双明手徽标的牌（默认与 playableCards 相同；实战模式只看结果时传所有合法牌） */
  candidateCards?: string[] | null;
  /** 已完成墩中庄家方赢得的墩数（右上角计分板） */
  declarerTricks?: number | null;
  /** 已完成的整墩数 */
  completedTricks?: number | null;
  /** 演示时遮挡手牌的座位（隐藏牌张与点数） */
  hiddenSeats?: Seat[] | null;
  /** 切换某座位的手牌遮挡（传入后牌桌右下角显示遮挡按钮） */
  onToggleMaskedSeat?: (seat: Seat) => void;
  /** 取消全部手牌遮挡 */
  onClearMaskedSeats?: () => void;
}

function isVulnerableSeat(vul: Vulnerability, seat: Seat): boolean {
  if (vul === 'All') return true;
  if (vul === 'None') return false;
  const ns = seat === 'N' || seat === 'S';
  return (vul === 'NS' && ns) || (vul === 'EW' && !ns);
}

function Ranks({
  ranks,
  suit,
  seat,
  playable,
  hintCard,
  candidates,
  candidatesPending,
  badgeCards,
  onPickCard,
}: {
  ranks: Board['deal']['N']['S'];
  suit: Suit;
  seat: Seat;
  playable: Set<string> | null;
  hintCard: string | null;
  candidates: Map<string, CandidateResult> | null;
  candidatesPending: boolean;
  badgeCards: Set<string> | null;
  onPickCard?: (seat: Seat, card: string) => void;
}) {
  if (ranks.length === 0) return <span className="bt-ranks is-void">—</span>;
  return (
    <span className="bt-ranks">
      {ranks.map((rank) => {
        const card = `${suit}${rank}`;
        const label = RANK_LABEL[rank];
        const canPick = Boolean(playable && playable.has(card) && onPickCard);
        const isHint = hintCard === card;
        const showBadge = Boolean(badgeCards && badgeCards.has(card));
        const res = showBadge ? (candidates?.get(card) ?? null) : null;
        const pending = showBadge && !res && candidatesPending;
        const deltaCls = res ? (res.delta > 0 ? 'is-up' : res.delta === 0 ? 'is-even' : 'is-down') : '';
        let title = `出 ${label}${SUIT_SYMBOL[suit]}`;
        if (isHint) title = `打出 ${label}${SUIT_SYMBOL[suit]}（按实战记录）`;
        if (res) {
          const deltaText = res.delta === 0 ? '刚好做成' : res.delta > 0 ? `超 ${res.delta} 墩` : `宕 ${-res.delta} 墩`;
          title = `出 ${label}${SUIT_SYMBOL[suit]}：庄家方 ${res.declarerTricks} 墩（目标 ${res.target}，${deltaText}）${
            res.best ? ' · 双明手最优' : ''
          }`;
        } else if (pending) {
          title = `出 ${label}${SUIT_SYMBOL[suit]}（双明手结果计算中…）`;
        }
        const badgeCls = `${res || pending ? 'has-dd' : ''} ${deltaCls} ${res?.best ? 'is-best' : ''} ${pending ? 'is-pending' : ''}`;
        const badgeNode = res ? (
          <span className="bt-rank-delta">{formatDelta(res.delta)}</span>
        ) : pending ? (
          <span className="bt-rank-delta">···</span>
        ) : null;
        return (
          <span key={rank} className={`bt-rank ${rank === 'T' ? 'rank-ten' : ''}`}>
            {canPick ? (
              <button
                type="button"
                className={`bt-rank-btn ${isHint ? 'is-hint' : ''} ${badgeCls}`}
                onClick={() => onPickCard?.(seat, card)}
                title={title}
              >
                <span className="bt-rank-label">{label}</span>
                {badgeNode}
              </button>
            ) : res || pending ? (
              // 实战模式显示双明手提示但不可点：与按钮同样渲染徽标，仅去掉交互
              <span className={`bt-rank-static ${badgeCls}`} title={title}>
                <span className="bt-rank-label">{label}</span>
                {badgeNode}
              </span>
            ) : (
              label
            )}
          </span>
        );
      })}
    </span>
  );
}

function HandPanel({
  seat,
  board,
  isDeclarer,
  activeSeat,
  playable,
  hintCard,
  candidates,
  candidatesPending,
  badgeCards,
  hidden = false,
  onPickCard,
}: {
  seat: Seat;
  board: Board;
  isDeclarer: boolean;
  hidden?: boolean;
  activeSeat: Seat | null;
  playable: Set<string> | null;
  hintCard: string | null;
  candidates: Map<string, CandidateResult> | null;
  candidatesPending: boolean;
  badgeCards: Set<string> | null;
  onPickCard?: (seat: Seat, card: string) => void;
}) {
  const players = playersOf(board);
  const hand = board.deal[seat];
  const hasCards = board.hasDeal && handCount(hand) > 0;
  // 有玩家名才展示，没有就留空（不再重复 North / East 等方位英文）
  const playerName = (players[seat] ?? '').trim();
  const hcp = hasCards ? countHcp(hand) : null;
  const canPickSeat = !hidden && activeSeat === seat && Boolean(playable && playable.size > 0 && onPickCard);
  // 双明手徽标只在轮到出牌的座位的手牌上显示；实战模式下牌不可点（只读徽标）
  const showBadges = !hidden && activeSeat === seat && Boolean(candidates && badgeCards && badgeCards.size > 0);

  return (
    <div className={`bt-hand bt-pos-${seat} ${isDeclarer ? 'is-declarer' : ''} ${canPickSeat ? 'is-active' : ''} ${hidden ? 'is-masked' : ''}`}>
      <div className="bt-hand-head">
        <span className="bt-seat-badge">{seat}</span>
        <div className="bt-hand-meta">
          {playerName && (
            <span className="bt-player" title={`${SEAT_ENGLISH[seat]} · ${playerName}`}>
              {playerName}
            </span>
          )}
          {hcp !== null && !hidden && (
            <span className="bt-hcp" title={`${hcp} 大牌点（HCP）`}>
              {hcp} <em>HCP</em>
            </span>
          )}
        </div>
      </div>
      {hidden ? (
        <div className="bt-hand-masked" role="note" aria-label={`${SEAT_ENGLISH[seat]} 家手牌已遮挡`}>
          <EyeOff size={18} aria-hidden="true" />
          <span>手牌已遮挡</span>
        </div>
      ) : (
        SUITS.map((suit) => (
          <div key={suit} className="bt-suit-row">
            <span className={`bt-suit-sym ${RED_SUITS.has(suit) ? 'is-red' : 'is-black'}`}>{SUIT_SYMBOL[suit]}</span>
            {hasCards ? (
              <Ranks
                ranks={sortSuitRanks(hand[suit])}
                suit={suit}
                seat={seat}
                playable={canPickSeat ? playable : null}
                hintCard={canPickSeat ? hintCard : null}
                candidates={showBadges ? candidates : null}
                candidatesPending={showBadges && candidatesPending}
                badgeCards={showBadges ? badgeCards : null}
                onPickCard={onPickCard}
              />
            ) : (
              <span className="bt-ranks is-void">{board.hasDeal ? '—' : '···'}</span>
            )}
          </div>
        ))
      )}
    </div>
  );
}

function TrickOverlay({ trick }: { trick: TableTrick }) {
  return (
    <div className="bt-trick">
      {trick.cards.map(({ seat, card }) => {
        const suit = card[0] as keyof typeof SUIT_SYMBOL;
        const rank = card[1]!;
        const red = RED_SUITS.has(suit as never);
        return (
          <span key={seat} className={`bt-trick-card pos-${seat} ${red ? 'is-red' : ''}`}>
            <span>{RANK_LABEL[rank as keyof typeof RANK_LABEL]}</span>
            <span className="tc-suit">{SUIT_SYMBOL[suit]}</span>
          </span>
        );
      })}
      <div className="bt-trick-label">
        <strong>第 {trick.trickNo} 墩</strong>
        {/* 只有第一墩才叫首攻，方位用 N/E/S/W 单字母；定约等其它信息放到牌桌角落 */}
        {trick.trickNo === 1 && <span className="bt-trick-lead">{trick.leader} 首攻</span>}
      </div>
    </div>
  );
}

export function BridgeTable({
  board,
  trick = null,
  activeSeat = null,
  playableCards = null,
  hintCard = null,
  onPickCard,
  candidates = null,
  candidatesPending = false,
  candidateCards = null,
  declarerTricks = null,
  completedTricks = null,
  hiddenSeats = null,
  onToggleMaskedSeat,
  onClearMaskedSeats,
}: BridgeTableProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const probeRef = useRef<HTMLSpanElement | null>(null);

  // 手机/微信放大字体（最小字号设置 / textZoom / text-size-adjust）会把牌桌内 cqw 小字放大，
  // 导致手牌被裁切。检测到牌张字号被放大时切换到自适应高度布局，并按实际字号设置行高。
  // 注意：必须用独立探针（不受 --bt-rank-font 影响）来测缩放倍率；若直接读 .bt-ranks 的
  // computed font-size 再写回 --bt-rank-font，会被字体缩放二次放大，在鸿蒙 WeChat 上形成
  // 反馈死循环（字号一路涨到 10000px，牌桌被撑成几万像素的空白绿块）。
  useEffect(() => {
    const root = rootRef.current;
    const probe = probeRef.current;
    if (!root || !probe) return;
    const apply = () => {
      const width = root.getBoundingClientRect().width;
      if (!width) return;
      const base = Math.min(38, Math.max(14, 0.032 * width));
      const measured = Number.parseFloat(window.getComputedStyle(probe).fontSize) || base;
      const zoom = measured / base;
      const needsFit = zoom > 1.08;
      const visual = needsFit ? Math.min(56, measured) : base;
      // 实际渲染字号 = 写入的 CSS 字号 × 字体缩放倍率；写入时反推回缩放前字号。
      const cssFont = needsFit ? visual / zoom : base;
      const state = needsFit ? `1:${visual.toFixed(2)}:${cssFont.toFixed(2)}` : '0';
      if (root.dataset.fontFit === state) return;
      root.dataset.fontFit = state;
      root.classList.toggle('is-font-fit', needsFit);
      if (needsFit) {
        root.style.setProperty('--bt-rank-font', `${visual.toFixed(2)}px`);
        root.style.setProperty('--bt-rank-font-css', `${cssFont.toFixed(2)}px`);
      } else {
        root.style.removeProperty('--bt-rank-font');
        root.style.removeProperty('--bt-rank-font-css');
      }
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(root);
    // 探针尺寸会随字体缩放变化，用来捕获运行期字号变化（部分 WebView 注入缩放样式后不会触发 root 尺寸变化）
    observer.observe(probe);
    window.addEventListener('resize', apply);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, [board, hiddenSeats]);

  const resolved = resolveContract(board);
  const result = resolveResult(board);
  const score = resolveScore(board);
  const vul = vulnerabilityOf(board);
  const dealer = dealerOf(board);
  const boardNo = boardNumberOf(board);
  const declarer = resolved.declarer;

  const contractMain = resolved.contract ? `${resolved.contract.level}${DENOM_LABEL[resolved.contract.denom]}` : null;
  const doubledMark = resolved.contract?.doubled === 2 ? 'XX' : resolved.contract?.doubled === 1 ? 'X' : '';
  const contractText = contractMain ? `${contractMain}${doubledMark}` : null;

  const isPlaceholderDeal = !board.hasDeal || SEATS.some((s) => handCount(board.deal[s]) === 0);
  const playable = playableCards && playableCards.length > 0 ? new Set(playableCards) : null;
  const badgeSet =
    candidateCards && candidateCards.length > 0
      ? new Set(candidateCards)
      : playable;
  const hiddenSet = new Set<Seat>(hiddenSeats ?? []);
  // 任意一家手牌被遮挡时，整个牌桌都不展示双明手结果（徽标/占位/提示）
  const ddSuppressed = hiddenSet.size > 0;
  const effCandidates = ddSuppressed ? null : candidates;
  const effCandidatesPending = ddSuppressed ? false : candidatesPending;
  const effBadgeSet = ddSuppressed ? null : badgeSet;

  return (
    <div
      ref={rootRef}
      className="bt"
      role="img"
      aria-label={`第 ${boardNo || '?'} 副牌桌：发牌 ${SEAT_ENGLISH[dealer]}，局况 ${VULNERABILITY_TEXT_MAP[vul]}；${
        contractMain ? `定约 ${contractMain}${doubledMark}，庄家 ${declarer ? SEAT_ENGLISH[declarer] : '未知'}` : resolved.passedOut ? '四家 Pass' : '尚未叫牌'
      }`}
    >
      <span ref={probeRef} className="bt-font-probe" aria-hidden="true">
        Ag
      </span>
      <div className="bt-corner bt-corner-tl">
        <div className="bt-corner-line">
          <span className="bt-corner-key">Board</span>
          <strong className="bt-board-no">{boardNo || '—'}</strong>
        </div>
        <div className="bt-corner-line" title={`发牌人 ${dealer}（${SEAT_ENGLISH[dealer]}）`}>
          <span className="bt-corner-key">Dealer</span>
          <strong className="bt-dealer-seat">{dealer}</strong>
        </div>
        {contractMain ? (
          <div className="bt-corner-line" title={`定约 ${contractMain}${doubledMark}，庄家 ${declarer ?? '未知'}`}>
            <span className="bt-corner-key">定约</span>
            <strong>
              {contractMain}
              {doubledMark} · {declarer ?? '?'}
            </strong>
          </div>
        ) : resolved.passedOut ? (
          <div className="bt-corner-line">
            <span className="bt-corner-key">定约</span>
            <strong>Pass Out</strong>
          </div>
        ) : null}
      </div>
      <div className="bt-corner bt-corner-tr">
        <span className="bt-corner-group" title={`局况：${VULNERABILITY_TEXT_MAP[vul]}`}>
          <span className="bt-corner-key">局况</span>
          <span className="bt-vul-mat" aria-label={`局况：${VULNERABILITY_TEXT_MAP[vul]}`}>
            <span className={`bt-vul-seat ${isVulnerableSeat(vul, 'N') ? 'is-vul' : ''}`}>N</span>
            <span className={`bt-vul-seat ${isVulnerableSeat(vul, 'E') ? 'is-vul' : ''}`}>E</span>
            <span className={`bt-vul-seat ${isVulnerableSeat(vul, 'S') ? 'is-vul' : ''}`}>S</span>
            <span className={`bt-vul-seat ${isVulnerableSeat(vul, 'W') ? 'is-vul' : ''}`}>W</span>
          </span>
        </span>
        {contractMain && completedTricks !== null && declarerTricks !== null && (
          <span
            className="bt-trick-count"
            title={`已完成 ${completedTricks} 墩：庄家 ${declarerTricks} 墩 · 防守 ${completedTricks - declarerTricks} 墩`}
          >
            <span className="bt-tc-label">庄家</span>
            <strong className="bt-tc-num">{declarerTricks}</strong>
            <span className="bt-tc-div" aria-hidden="true" />
            <span className="bt-tc-label">防守</span>
            <strong className="bt-tc-num">{completedTricks - declarerTricks}</strong>
          </span>
        )}
      </div>

      {onToggleMaskedSeat && onClearMaskedSeats && (
        <div className="bt-mask-control" onClick={(e) => e.stopPropagation()}>
          <HandMaskMenu
            masked={hiddenSet ? Array.from(hiddenSet) : []}
            onToggle={onToggleMaskedSeat}
            onClear={onClearMaskedSeats}
          />
        </div>
      )}

      <div className="bt-grid">
        <HandPanel
          seat="N"
          board={board}
          isDeclarer={declarer === 'N'}
          hidden={hiddenSet.has('N')}
          activeSeat={activeSeat}
          playable={playable}
          hintCard={hintCard}
          candidates={effCandidates}
          candidatesPending={effCandidatesPending}
          badgeCards={effBadgeSet}
          onPickCard={onPickCard}
        />
        <HandPanel
          seat="W"
          board={board}
          isDeclarer={declarer === 'W'}
          hidden={hiddenSet.has('W')}
          activeSeat={activeSeat}
          playable={playable}
          hintCard={hintCard}
          candidates={effCandidates}
          candidatesPending={effCandidatesPending}
          badgeCards={effBadgeSet}
          onPickCard={onPickCard}
        />
        <HandPanel
          seat="E"
          board={board}
          isDeclarer={declarer === 'E'}
          hidden={hiddenSet.has('E')}
          activeSeat={activeSeat}
          playable={playable}
          hintCard={hintCard}
          candidates={effCandidates}
          candidatesPending={effCandidatesPending}
          badgeCards={effBadgeSet}
          onPickCard={onPickCard}
        />
        <HandPanel
          seat="S"
          board={board}
          isDeclarer={declarer === 'S'}
          hidden={hiddenSet.has('S')}
          activeSeat={activeSeat}
          playable={playable}
          hintCard={hintCard}
          candidates={effCandidates}
          candidatesPending={effCandidatesPending}
          badgeCards={effBadgeSet}
          onPickCard={onPickCard}
        />

        <div className="bt-pos-C">
          {trick ? (
            <TrickOverlay trick={trick} />
          ) : (
            <div className="bt-center-card">
              {contractMain ? (
                <>
                  <div className="bt-contract">
                    {contractMain}
                    {doubledMark && <span className="bt-dbl">{doubledMark}</span>}
                  </div>
                  <div className="bt-declarer">庄家 {declarer ?? '待定'}</div>
                  {result.tricks !== null && score ? (
                    <div className="bt-result-row">
                      <span
                        className={`bt-result-pill ${score.made ? 'is-positive' : 'is-negative'}`}
                        title={`${result.tricks} 墩`}
                      >
                        {formatDelta(score.delta)} · {result.tricks} 墩
                      </span>
                      <span className="bt-result-note">{formatNsScore(score.nsScore)}</span>
                    </div>
                  ) : (
                    <div className="bt-result-row">
                      <span className="bt-result-note">尚无打牌结果</span>
                    </div>
                  )}
                </>
              ) : resolved.passedOut ? (
                <>
                  <div className="bt-contract is-passout">PASS OUT</div>
                  <div className="bt-declarer">四家 Pass · 双方 0 分</div>
                </>
              ) : (
                <>
                  <div className="bt-contract is-empty">尚未叫牌</div>
                  <div className="bt-empty-note">{isPlaceholderDeal ? '在「编辑牌局」中录入牌型与叫牌' : '在「编辑牌局」中录入叫牌'}</div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const VULNERABILITY_TEXT_MAP: Record<Vulnerability, string> = {
  None: '双方无局',
  NS: '南北有局',
  EW: '东西有局',
  All: '双方有局',
};

export { SEATS, RANKS };
