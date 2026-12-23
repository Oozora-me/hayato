'use client';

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
  SEAT_NAME,
} from '@/lib/core/cards';
import { DENOM_LABEL, VULNERABILITY_TEXT } from '@/lib/core/auction';
import {
  boardNumberOf,
  dealerOf,
  playersOf,
  resolveContract,
  resolveResult,
  resolveScore,
  scoringOf,
  vulnerabilityOf,
} from '@/lib/core/board';
import { formatNsScore } from '@/lib/core/scoring';
import type { Board, Seat, Vulnerability } from '@/lib/core/types';

export interface TableTrick {
  cards: { seat: Seat; card: string }[];
  trickNo: number;
  totalTricks: number;
  leader: Seat;
}

interface BridgeTableProps {
  board: Board;
  trick?: TableTrick | null;
}

function isVulnerableSeat(vul: Vulnerability, seat: Seat): boolean {
  if (vul === 'All') return true;
  if (vul === 'None') return false;
  const ns = seat === 'N' || seat === 'S';
  return (vul === 'NS' && ns) || (vul === 'EW' && !ns);
}

function Ranks({ ranks }: { ranks: Board['deal']['N']['S'] }) {
  if (ranks.length === 0) return <span className="bt-ranks is-void">—</span>;
  return (
    <span className="bt-ranks">
      {ranks.map((rank) => (
        <span key={rank} className={rank === 'T' ? 'rank-ten' : undefined}>
          {RANK_LABEL[rank]}
        </span>
      ))}
    </span>
  );
}

function HandPanel({
  seat,
  board,
  isDeclarer,
}: {
  seat: Seat;
  board: Board;
  isDeclarer: boolean;
}) {
  const players = playersOf(board);
  const hand = board.deal[seat];
  const hasCards = board.hasDeal && handCount(hand) > 0;
  const name = players[seat] || SEAT_ENGLISH[seat];
  const hcp = hasCards ? countHcp(hand) : null;

  return (
    <div className={`bt-hand bt-pos-${seat} ${isDeclarer ? 'is-declarer' : ''}`}>
      <div className="bt-hand-head">
        <span className="bt-seat-badge">{seat}</span>
        <span className="bt-player" title={`${SEAT_ENGLISH[seat]} · ${name}`}>
          {name}
        </span>
        {isDeclarer ? (
          <span className="bt-role" title={hcp !== null ? `庄家 · ${hcp} 大牌点` : '庄家'}>
            庄家
          </span>
        ) : (
          hcp !== null && (
            <span className="bt-hcp" title={`${hcp} 大牌点（HCP）`}>
              {hcp} <em>HCP</em>
            </span>
          )
        )}
      </div>
      {SUITS.map((suit) => (
        <div key={suit} className="bt-suit-row">
          <span className={`bt-suit-sym ${RED_SUITS.has(suit) ? 'is-red' : 'is-black'}`}>{SUIT_SYMBOL[suit]}</span>
          {hasCards ? (
            <Ranks ranks={sortSuitRanks(hand[suit])} />
          ) : (
            <span className="bt-ranks is-void">{board.hasDeal ? '—' : '···'}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function TrickOverlay({ trick, contractText }: { trick: TableTrick; contractText: string | null }) {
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
        {trick.cards.length}/4 · {SEAT_ENGLISH[trick.leader]} 首攻
        {contractText && <span className="bt-trick-contract">定约 {contractText}</span>}
      </div>
    </div>
  );
}

export function BridgeTable({ board, trick = null }: BridgeTableProps) {
  const resolved = resolveContract(board);
  const result = resolveResult(board);
  const score = resolveScore(board);
  const vul = vulnerabilityOf(board);
  const dealer = dealerOf(board);
  const boardNo = boardNumberOf(board);
  const scoring = scoringOf(board);
  const players = playersOf(board);
  const declarer = resolved.declarer;

  const contractMain = resolved.contract ? `${resolved.contract.level}${DENOM_LABEL[resolved.contract.denom]}` : null;
  const doubledMark = resolved.contract?.doubled === 2 ? 'XX' : resolved.contract?.doubled === 1 ? 'X' : '';
  const contractText = contractMain ? `${contractMain}${doubledMark}` : null;

  const isPlaceholderDeal = !board.hasDeal || SEATS.some((s) => handCount(board.deal[s]) === 0);
  const vulShort = vul === 'None' ? '无局' : vul === 'All' ? '双有' : vul === 'NS' ? 'NS' : 'EW';

  return (
    <div
      className="bt"
      role="img"
      aria-label={`第 ${boardNo || '?'} 副牌桌：发牌 ${SEAT_ENGLISH[dealer]}，局况 ${VULNERABILITY_TEXT[vul]}；${
        contractMain ? `定约 ${contractMain}${doubledMark}，庄家 ${declarer ? SEAT_ENGLISH[declarer] : '未知'}` : resolved.passedOut ? '四家 Pass' : '尚未叫牌'
      }`}
    >
      <div className="bt-corner bt-corner-tl">
        <span className="bt-corner-key">Board</span>
        <strong className="bt-board-no">{boardNo || '—'}</strong>
      </div>
      <div className="bt-corner bt-corner-tr">
        <span className="bt-corner-key">局况</span>
        <span className="bt-vul-mat" aria-label={`局况：${VULNERABILITY_TEXT[vul]}`}>
          <span className={`bt-vul-seat ${isVulnerableSeat(vul, 'N') ? 'is-vul' : ''}`}>N</span>
          <span className={`bt-vul-seat ${isVulnerableSeat(vul, 'E') ? 'is-vul' : ''}`}>E</span>
          <span className={`bt-vul-seat ${isVulnerableSeat(vul, 'S') ? 'is-vul' : ''}`}>S</span>
          <span className={`bt-vul-seat ${isVulnerableSeat(vul, 'W') ? 'is-vul' : ''}`}>W</span>
        </span>
      </div>
      <div className="bt-corner bt-corner-bl">
        <span className="bt-corner-key">Dealer</span>
        <strong className="bt-dealer-seat">{dealer}</strong>
        <span className="bt-corner-extra">{SEAT_NAME[dealer]}家</span>
      </div>
      <div className="bt-corner bt-corner-br">
        {scoring ? (
          <>
            <span className="bt-corner-key">Scoring</span>
            <strong>{scoring}</strong>
          </>
        ) : (
          <>
            <span className="bt-corner-key">Vul</span>
            <strong>{VULNERABILITY_TEXT[vul]}</strong>
          </>
        )}
      </div>

      <div className="bt-grid">
        <HandPanel seat="N" board={board} isDeclarer={declarer === 'N'} />
        <HandPanel seat="W" board={board} isDeclarer={declarer === 'W'} />
        <HandPanel seat="E" board={board} isDeclarer={declarer === 'E'} />
        <HandPanel seat="S" board={board} isDeclarer={declarer === 'S'} />

        <div className="bt-pos-C">
          {trick ? (
            <TrickOverlay trick={trick} contractText={contractText ? `${contractText} · 庄 ${declarer}` : null} />
          ) : (
            <div className="bt-center-card">
              <div className="bt-meta-row">
                <span className="bt-meta" title={`发牌人：${SEAT_ENGLISH[dealer]}（${SEAT_NAME[dealer]}家）`}>
                  <span className="bt-meta-label">发牌</span>
                  <strong>{dealer}</strong>
                  <span className="bt-meta-extra">{SEAT_NAME[dealer]}家</span>
                </span>
                <span
                  className={`bt-meta ${vul !== 'None' ? 'is-vul' : ''}`}
                  title={`局况：${VULNERABILITY_TEXT[vul]}`}
                >
                  <span className="bt-meta-label">局况</span>
                  <strong>{vulShort}</strong>
                </span>
              </div>
              {contractMain ? (
                <>
                  <div className="bt-contract">
                    {contractMain}
                    {doubledMark && <span className="bt-dbl">{doubledMark}</span>}
                  </div>
                  <div className="bt-declarer">
                    庄家 {declarer ? `${SEAT_ENGLISH[declarer]} · ${players[declarer] || SEAT_NAME[declarer]}`.trim() : '待定'}
                  </div>
                  {result.tricks !== null && score ? (
                    <div className="bt-result-row">
                      <span className={`bt-result-pill ${score.made ? 'is-positive' : 'is-negative'}`}>
                        {score.made
                          ? score.delta === 0
                            ? `${result.tricks} 墩 · 刚好做成`
                            : `${result.tricks} 墩 · 超 ${score.delta}`
                          : `${result.tricks} 墩 · 宕 ${-score.delta}`}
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

export { SEATS, RANKS };
