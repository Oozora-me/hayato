'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Eraser,
  LayoutGrid,
  Lock,
  MessageSquareText,
  Shuffle,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { SelectField } from '@/components/select-field';
import {
  AUCTION_COLUMNS,
  DENOM_LABEL,
  DENOM_ORDER,
  auctionEndIndex,
  auctionGridRows,
  auctionLegality,
  callLabel,
  deriveContract,
  formatContract,
  parseBidCall,
} from '@/lib/core/auction';
import { cloneBoard, resolveContract, withTag } from '@/lib/core/board';
import {
  RANKS,
  RANK_LABEL,
  RED_SUITS,
  SEATS,
  SEAT_FULL_NAME,
  SEAT_NAME,
  SUITS,
  SUIT_SYMBOL,
  addCardToHand,
  countHcp,
  dealCards,
  emptyHands,
  handCount,
  missingCards,
  nextSeat,
  parseDeal,
  randomDeal,
  removeCardFromHand,
  shapeOf,
  sortSuitRanks,
  validateDeal,
} from '@/lib/core/cards';
import type { Board, Denom, Rank, Seat } from '@/lib/core/types';

type EditorTab = 'deal' | 'auction';

/** 叫品面板排列：按花色分行、1-7 阶排列（7 列 × 5 行，比按级别 5 列 × 7 行更省高度） */
const BID_PAD_ORDER: string[] = DENOM_ORDER.flatMap((denom) => Array.from({ length: 7 }, (_, i) => `${i + 1}${denom}`));

interface EditorProps {
  board: Board;
  onChange: (next: Board) => void;
}

interface BoardEditorProps extends EditorProps {
  className?: string;
}

/** 由当前定约/庄家推导默认首攻方位（庄家左手）；尚无定约时按叫牌起始方位（发牌方）左手 */
function derivedPlayStart(board: Board): Seat {
  const declarer = resolveContract(board).declarer ?? deriveContract(board.auction, board.auctionStart)?.declarer ?? null;
  return declarer ? nextSeat(declarer) : nextSeat(board.auctionStart);
}

/** 牌局编辑器：只编辑牌型与叫牌（本地演示）；原始标签与出牌记录保持不动，并自动消除与叫牌的冲突 */
export function BoardEditor({ board, onChange, className = '' }: BoardEditorProps) {
  const [tab, setTab] = useState<EditorTab>('deal');
  const emitChange = (next: Board) => {
    const auctionChanged =
      next.auctionStart !== board.auctionStart ||
      next.auction.length !== board.auction.length ||
      next.auction.some((c, i) => c.call !== board.auction[i]?.call || c.note !== board.auction[i]?.note);
    let adjusted = next;

    // 叫牌是定约与庄家的唯一来源：去掉会覆盖叫牌推导的 Contract / Declarer 标签
    if (auctionChanged) {
      adjusted = withTag(withTag(adjusted, 'Contract', null), 'Declarer', null);
    }

    // 庄家变化导致首攻方变化：无出牌记录时同步首攻方位；有出牌记录时原记录已不匹配，一并清掉
    const prevLeader = derivedPlayStart(board);
    const nextLeader = derivedPlayStart(adjusted);
    if (nextLeader !== prevLeader) {
      if (adjusted.play.length > 0) {
        adjusted = withTag({ ...adjusted, play: [] }, 'Result', null);
      }
      adjusted = { ...adjusted, playStart: nextLeader };
    }

    // 修改牌型后，原来的出牌记录不再适用
    if (
      adjusted.play.length > 0 &&
      (adjusted.hasDeal !== board.hasDeal || JSON.stringify(adjusted.deal) !== JSON.stringify(board.deal))
    ) {
      adjusted = { ...adjusted, play: [] };
    }

    onChange(adjusted);
  };
  const tabs: { key: EditorTab; label: string; icon: typeof LayoutGrid; hint: string }[] = [
    { key: 'deal', label: '牌型', icon: LayoutGrid, hint: board.hasDeal ? `${dealCards(board.deal).length} 张` : '未录入' },
    { key: 'auction', label: '叫牌', icon: MessageSquareText, hint: `${board.auction.length}` },
  ];

  return (
    <div className={`flex h-full min-h-0 flex-col ${className}`}>
      <div className="flex items-center gap-1 overflow-x-auto border-b border-line pb-2">
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
                active ? 'bg-primary text-primary-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
              }`}
            >
              <t.icon size={14} />
              {t.label}
              {t.hint && (
                <span className={`rounded-full px-1.5 text-[10.5px] tnum ${active ? 'bg-white/15' : 'bg-surface-2 text-muted'}`}>{t.hint}</span>
              )}
            </button>
          );
        })}
      </div>
      <div className={`min-h-0 flex-1 pt-3.5 pr-0.5 ${tab === 'auction' ? 'overflow-hidden' : 'overflow-y-auto'}`}>
        {tab === 'deal' && <DealEditor board={board} onChange={emitChange} />}
        {tab === 'auction' && <AuctionEditor board={board} onChange={emitChange} />}
      </div>
    </div>
  );
}

/* ============================== 牌型编辑 ============================== */

function DealEditor({ board, onChange }: EditorProps) {
  const [activeSeat, setActiveSeat] = useState<Seat>('N');
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteErrors, setPasteErrors] = useState<string[]>([]);

  const pool = useMemo(() => missingCards(board.deal), [board.deal]);
  const issues = board.hasDeal ? validateDeal(board.deal) : [];
  const complete = board.hasDeal && issues.length === 0;
  const activeCount = handCount(board.deal[activeSeat]);

  const commit = (mutate: (b: Board) => void) => {
    const next = cloneBoard(board);
    mutate(next);
    onChange(next);
  };

  const addCard = (card: string) => {
    commit((b) => {
      b.hasDeal = true;
      addCardToHand(b.deal[activeSeat], card);
    });
  };

  const removeCard = (seat: Seat, card: string) => {
    commit((b) => {
      removeCardFromHand(b.deal[seat], card);
    });
  };

  const randomize = () => {
    onChange({ ...board, deal: randomDeal(), hasDeal: true });
  };

  const clearDeal = () => {
    onChange({ ...board, deal: emptyHands(), hasDeal: false });
  };

  const applyDealText = () => {
    const parsed = parseDeal(pasteText);
    if (parsed.errors.length > 0) {
      setPasteErrors(parsed.errors);
      return;
    }
    setPasteErrors([]);
    setPasteText('');
    setShowPaste(false);
    onChange({ ...board, deal: parsed.hands, hasDeal: true });
  };

  return (
    <div className="space-y-3">
      {complete ? (
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-success">
          <Check size={13} className="shrink-0" /> 牌型完整：52 张 · 每家 13 张，可进行双明手分析
        </div>
      ) : (
        <div className="rounded-xl border border-gold/35 bg-gold-soft/45 px-3 py-2 text-[12.5px] leading-relaxed text-ink-2">
          <div className="flex items-center gap-1.5 font-semibold text-gold">
            <TriangleAlert size={14} />
            {board.hasDeal ? '牌型尚未完整' : '尚未录入牌型'}
          </div>
          {issues.length > 0 ? (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-2">
              {issues.slice(0, 3).map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
              {issues.length > 3 && <li>另有 {issues.length - 3} 项问题…</li>}
            </ul>
          ) : (
            <p className="mt-0.5 text-muted">从下方牌池逐张点选，或使用「随机发牌」「粘贴 Deal」快速录入。</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className="btn btn-sm btn-surface" onClick={randomize} title="随机洗牌并分给四家">
          <Shuffle size={13} /> 随机发牌
        </button>
        <button type="button" className="btn btn-sm btn-surface" onClick={() => setShowPaste((v) => !v)} title="粘贴整段 Deal 字符串">
          <ClipboardPaste size={13} /> 粘贴 Deal
        </button>
        <button type="button" className="btn btn-sm btn-danger" onClick={clearDeal} title="清空全部牌型">
          <Eraser size={13} /> 清空
        </button>
        <span className="ml-auto hidden text-[11px] text-muted lg:inline">点手牌中的牌可移除，点下方牌池可加入当前方位</span>
      </div>

      {showPaste && (
        <div className="animate-pop space-y-2 rounded-xl border border-line bg-surface-2/50 p-3">
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={3}
            spellCheck={false}
            placeholder="粘贴 PBN Deal 字符串，例如：N:AKQ2.K53.AJ4.762 T987.9762.QT7.K3 ..."
            className="w-full resize-y rounded-lg border border-line bg-surface px-2.5 py-2 font-mono text-[12px] leading-relaxed text-ink placeholder:text-muted/50 focus:border-gold focus:outline-none"
          />
          {pasteErrors.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-danger">
              {pasteErrors.slice(0, 4).map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
              {pasteErrors.length > 4 && <li>另有 {pasteErrors.length - 4} 项错误…</li>}
            </ul>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-muted">格式：起始方位:四手牌，每家四个花色段用 . 分隔；T 可写成 10</span>
            <div className="flex shrink-0 gap-1.5">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setShowPaste(false);
                  setPasteErrors([]);
                }}
              >
                收起
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={applyDealText} disabled={!pasteText.trim()}>
                解析并应用
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {SEATS.map((seat) => {
          const hand = board.deal[seat];
          const count = handCount(hand);
          const active = activeSeat === seat;
          return (
            <div
              key={seat}
              className={`rounded-xl border bg-surface p-2.5 transition-colors ${
                active ? 'border-gold ring-1 ring-gold/35' : 'border-line'
              }`}
            >
              <button
                type="button"
                className="flex w-full items-center gap-2 text-left"
                onClick={() => setActiveSeat(seat)}
                title={`点击后，新增的牌会进入${SEAT_FULL_NAME[seat]}`}
              >
                <span
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-[12px] font-bold ${
                    seat === 'N' || seat === 'S' ? 'bg-primary text-primary-ink' : 'bg-surface-3 text-ink-2'
                  }`}
                >
                  {seat}
                </span>
                <span className="text-[12.5px] font-semibold text-ink">{SEAT_NAME[seat]}家</span>
                <span className={`ml-auto text-[11.5px] tnum ${count === 13 ? 'text-muted' : 'font-semibold text-danger'}`}>
                  {count}/13
                </span>
              </button>
              <div className="mt-1 text-[11px] text-muted tnum">
                {count > 0 ? `${countHcp(hand)} 点 · 牌型 ${shapeOf(hand)}` : '空'}
              </div>
              <div className="mt-1.5 space-y-1">
                {SUITS.map((suit) => {
                  const ranks = sortSuitRanks(hand[suit]);
                  const red = RED_SUITS.has(suit);
                  return (
                    <div key={suit} className="flex min-h-[24px] items-center gap-1.5">
                      <span className={`w-4 shrink-0 text-center text-[14px] leading-none ${red ? 'text-suit-red' : 'text-suit-black'}`}>
                        {SUIT_SYMBOL[suit]}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {ranks.length === 0 ? (
                          <span className="text-[11px] text-muted/50">—</span>
                        ) : (
                          ranks.map((rank) => (
                            <button
                              key={rank}
                              type="button"
                              onClick={() => removeCard(seat, `${suit}${rank}`)}
                              className={`h-6 min-w-[22px] rounded-md border border-line px-1 text-[12.5px] font-semibold leading-none transition-colors hover:border-danger/50 hover:bg-danger-soft hover:text-danger ${
                                red ? 'text-suit-red' : 'text-suit-black'
                              }`}
                              title={`从${SEAT_NAME[seat]}家移除 ${RANK_LABEL[rank]}${SUIT_SYMBOL[suit]}`}
                            >
                              {RANK_LABEL[rank]}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* 未分配的牌池：吸底常驻，切换方位不用滚回顶部 */}
      <div className="sticky bottom-0 z-10 rounded-xl border border-line bg-surface p-2.5 shadow-[0_10px_24px_-16px_rgba(40,30,10,0.4)]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <div className="text-[12px] font-semibold text-ink">
            未分配的牌 <span className="ml-0.5 font-normal text-muted tnum">{pool.length} 张</span>
          </div>
          <div className="ml-auto flex items-center gap-0.5 rounded-full border border-line bg-surface-2/60 p-0.5">
            <span className="pl-1.5 pr-0.5 text-[11px] text-muted">添加到</span>
            {SEATS.map((seat) => {
              const c = handCount(board.deal[seat]);
              const active = activeSeat === seat;
              return (
                <button
                  key={seat}
                  type="button"
                  onClick={() => setActiveSeat(seat)}
                  className={`inline-flex h-6 items-center gap-0.5 rounded-full px-2 text-[11.5px] font-semibold transition-colors ${
                    active ? 'bg-primary text-primary-ink' : 'text-ink-2 hover:bg-surface'
                  }`}
                  title={`把点选的牌添加到${SEAT_FULL_NAME[seat]}（当前 ${c}/13 张）`}
                >
                  {seat}
                  <span className="text-[10px] font-normal opacity-75 tnum">{c}</span>
                </button>
              );
            })}
          </div>
        </div>
        {pool.length === 0 ? (
          <div className="mt-1.5 text-[11.5px] text-success">全部 52 张牌都已分配，没有剩余牌张。</div>
        ) : (
          <div className="mt-2 space-y-1.5">
            {SUITS.map((suit) => {
              const cards = pool
                .filter((c) => c[0] === suit)
                .sort((a, b) => RANKS.indexOf(a[1] as Rank) - RANKS.indexOf(b[1] as Rank));
              if (cards.length === 0) return null;
              const red = RED_SUITS.has(suit);
              return (
                <div key={suit} className="flex flex-wrap items-center gap-1.5">
                  <span className={`w-4 shrink-0 text-center text-[14px] ${red ? 'text-suit-red' : 'text-suit-black'}`}>
                    {SUIT_SYMBOL[suit]}
                  </span>
                  {cards.map((card) => (
                    <button
                      key={card}
                      type="button"
                      className={`pick-card ${red ? 'is-red' : 'is-black'}`}
                      disabled={activeCount >= 13}
                      onClick={() => addCard(card)}
                      title={
                        activeCount >= 13
                          ? `${SEAT_NAME[activeSeat]}家已有 13 张，请先移除一张或切换方位`
                          : `把 ${RANK_LABEL[card[1] as Rank]}${SUIT_SYMBOL[suit]} 添加到${SEAT_NAME[activeSeat]}家`
                      }
                    >
                      {RANK_LABEL[card[1] as Rank]}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================== 叫牌编辑 ============================== */

function CallText({ call, className = '' }: { call: string; className?: string }) {
  const bid = parseBidCall(call);
  if (!bid) return <span className={className}>{callLabel(call)}</span>;
  const color = bid.denom === 'S' || bid.denom === 'C' ? 'text-suit-black' : bid.denom === 'NT' ? 'text-primary' : 'text-suit-red';
  return (
    <span className={`inline-flex items-baseline gap-0.5 font-semibold ${className}`}>
      {bid.level}
      <span className={color}>{DENOM_LABEL[bid.denom]}</span>
    </span>
  );
}

function AuctionEditor({ board, onChange }: EditorProps) {
  const calls = board.auction;
  const derived = deriveContract(calls, board.auctionStart);
  const legality = auctionLegality(calls, board.auctionStart);
  const { closed, nextSeat } = legality;
  const rows = auctionGridRows(calls, board.auctionStart);
  const validEnd = auctionEndIndex(calls);
  const gridRef = useRef<HTMLDivElement | null>(null);

  // 新增叫品后把叫牌表滚到底部，最新一行始终可见
  useEffect(() => {
    const el = gridRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [calls.length]);

  const commit = (mutate: (b: Board) => void) => {
    const next = cloneBoard(board);
    mutate(next);
    onChange(next);
  };
  const addCall = (call: string) => {
    if (closed) return;
    commit((b) => void b.auction.push({ call }));
  };
  /** 点击叫牌表中的某个叫品：删除它及之后的所有叫品（便于从任意一步重新叫） */
  const removeFrom = (index: number) => commit((b) => void b.auction.splice(index));
  const undoLast = () => commit((b) => void b.auction.pop());
  const clearAuction = () => commit((b) => void (b.auction = []));

  const callTone = (call: string) => {
    if (call === 'Pass' || call === 'AP') return 'text-muted font-medium';
    if (call === 'X' || call === 'XX') return 'text-danger font-bold';
    return 'text-ink';
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      {/* 顶部：起始方位 + 推导定约 + 撤销/清空 */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5">
        <label className="flex items-center gap-1.5 text-[12px] text-muted">
          起始方位
          <SelectField
            value={board.auctionStart}
            onChange={(e) => onChange({ ...board, auctionStart: e.target.value as Seat })}
            wrapperClassName="inline-flex items-center"
            className="h-7 rounded-lg border border-line bg-surface pl-2 pr-7 text-[12.5px] text-ink focus:border-gold focus:outline-none"
            title="选择叫牌起始方位"
          >
            {SEATS.map((s) => (
              <option key={s} value={s}>
                {s} · {SEAT_NAME[s]}家
              </option>
            ))}
          </SelectField>
        </label>
        <span className="inline-flex min-w-0 items-center rounded-full border border-primary/20 bg-primary-soft/50 px-2.5 py-1 text-[12px]">
          {derived ? (
            <span className="truncate font-semibold text-ink">
              {formatContract({ level: derived.level, denom: derived.denom, doubled: derived.doubled })} · 庄家 {derived.declarer}（
              {derived.declarer === 'N' || derived.declarer === 'S' ? '南北' : '东西'}方）
            </span>
          ) : (
            <span className="text-muted">尚无定约（全部 Pass 即 Passed Out）</span>
          )}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={undoLast}
            disabled={calls.length === 0}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-40"
            title="撤销最后一个叫品"
          >
            <Undo2 size={12} /> 撤销
          </button>
          <button
            type="button"
            onClick={clearAuction}
            disabled={calls.length === 0}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:pointer-events-none disabled:opacity-40"
            title="清空全部叫牌"
          >
            <Eraser size={12} /> 清空
          </button>
        </div>
      </div>

      {/* 叫牌过程：W N E S 四列，每行正好一轮叫牌；高度自适应，叫牌多了在表格内滚动，不顶走下方叫品面板 */}
      <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-line bg-surface-2/40 p-2">
        <div className="mb-1.5 flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-1 text-[12px]">
          <span
            className="cursor-help text-muted"
            title="点任意叫品可删除它及之后的叫牌；W N E S 每行正好一轮"
          >
            叫牌过程 <span className="tnum text-ink-2">{calls.length}</span> 个叫品
          </span>
          {closed ? (
            <span className="inline-flex items-center gap-1 font-semibold text-gold">
              <Lock size={12} /> 叫牌已结束
            </span>
          ) : (
            <span className="text-muted">
              下一叫：
              <strong className="font-semibold text-ink">
                {nextSeat} · {SEAT_NAME[nextSeat]}家
              </strong>
            </span>
          )}
        </div>
        <div ref={gridRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden rounded-lg border border-line bg-surface">
          <table className="w-full table-fixed border-collapse text-center">
            <thead className="sticky top-0 z-[1]">
              <tr className="bg-surface-2/95 backdrop-blur-sm">
                {AUCTION_COLUMNS.map((seat) => {
                  const isDealer = seat === board.auctionStart;
                  return (
                    <th key={seat} className="px-1 py-1.5">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] ${
                          isDealer ? 'text-gold' : 'text-muted'
                        }`}
                        title={isDealer ? `${SEAT_FULL_NAME[seat]}开叫` : undefined}
                      >
                        {seat}
                        {isDealer && <span className="h-1 w-1 rounded-full bg-gold" />}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-3 text-[12px] text-muted">
                    还没有叫牌。点下方叫品即可按轮记录，每行 4 个叫品。
                  </td>
                </tr>
              ) : (
                rows.map((row, ri) => (
                  <tr key={ri} className="border-t border-line/70">
                    {row.map((cell, ci) => {
                      const call = cell.call;
                      if (!call) {
                        return (
                          <td key={ci} className="px-1 py-0.5">
                            <span className="block h-7 rounded-md border border-dashed border-line/45" aria-hidden />
                          </td>
                        );
                      }
                      const invalid = cell.index >= validEnd;
                      const latest = cell.index === calls.length - 1;
                      return (
                        <td key={ci} className="px-1 py-0.5">
                          <button
                            type="button"
                            onClick={() => removeFrom(cell.index)}
                            title={
                              invalid
                                ? `叫牌结束后的非法叫品（${callLabel(call.call)}），点击删除`
                                : `删除这个叫品及之后的叫牌（${callLabel(call.call)}）`
                            }
                            className={`group inline-flex h-7 w-full items-center justify-center gap-0.5 rounded-md border text-[13.5px] leading-none transition-colors ${
                              invalid
                                ? 'border-danger/45 bg-danger-soft/45 hover:border-danger hover:bg-danger-soft'
                                : latest
                                  ? 'border-gold/55 bg-gold-soft/35 ring-1 ring-gold/25 hover:border-danger/45 hover:bg-danger-soft'
                                  : 'border-line/70 bg-surface hover:border-danger/45 hover:bg-danger-soft'
                            }`}
                          >
                            <CallText call={call.call} className={invalid ? 'text-danger' : callTone(call.call)} />
                            <Trash2 size={11} className="ml-0.5 hidden shrink-0 text-muted group-hover:inline group-hover:text-danger" />
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 出价面板：固定在底部，始终可点 Pass/X/XX */}
      {closed ? (
        <div className="shrink-0 rounded-xl border border-dashed border-line bg-surface-2/40 px-3 py-3 text-center text-[12.5px] text-muted">
          叫牌已结束
          {derived ? (
            <>
              ，定约 <strong className="font-semibold text-ink">{formatContract({ level: derived.level, denom: derived.denom, doubled: derived.doubled })}</strong> · 庄家{' '}
              {derived.declarer}
            </>
          ) : (
            '（全部 Pass）'
          )}
          。要继续修改请先撤销或清空叫牌。
        </div>
      ) : (
        <div className="shrink-0 rounded-xl border border-line bg-surface p-2.5">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11.5px] text-muted">
            <span>
              点击记录为{' '}
              <strong className="font-semibold text-ink">
                {nextSeat} · {SEAT_NAME[nextSeat]}家
              </strong>
            </span>
            <span>灰色表示当前不合法</span>
          </div>
          <div className="grid grid-cols-7 gap-1">
            {BID_PAD_ORDER.map((bid) => {
              const level = bid.slice(0, 1);
              const denom = bid.slice(1) as Denom;
              const allowed = legality.bidAllowed(bid);
              const color = denom === 'S' || denom === 'C' ? 'text-suit-black' : denom === 'NT' ? 'text-primary' : 'text-suit-red';
              return (
                <button
                  key={bid}
                  type="button"
                  disabled={!allowed}
                  onClick={() => addCall(bid)}
                  className="inline-flex h-[26px] items-center justify-center gap-0.5 rounded-lg border border-line bg-surface text-[12.5px] font-semibold text-ink transition-all hover:border-gold hover:bg-gold-soft disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:border-line disabled:hover:bg-surface"
                  title={allowed ? `叫 ${level}${DENOM_LABEL[denom]}` : '必须高于当前定约'}
                >
                  {level}
                  <span className={color}>{DENOM_LABEL[denom]}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-1 grid grid-cols-3 gap-1">
            <button
              type="button"
              disabled={!legality.passAllowed}
              onClick={() => addCall('Pass')}
              className="inline-flex h-[26px] items-center justify-center rounded-lg border border-line bg-surface text-[12.5px] font-semibold text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-25"
            >
              Pass
            </button>
            <button
              type="button"
              disabled={!legality.xAllowed}
              onClick={() => addCall('X')}
              title={legality.xAllowed ? '加倍（对上一个对方定约）' : '只有对方叫出定约且尚未加倍时可用'}
              className="inline-flex h-[26px] items-center justify-center rounded-lg border border-line bg-surface text-[12.5px] font-bold text-danger transition-colors hover:border-danger/50 hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:border-line disabled:hover:bg-surface"
            >
              X
            </button>
            <button
              type="button"
              disabled={!legality.xxAllowed}
              onClick={() => addCall('XX')}
              title={legality.xxAllowed ? '再加倍' : '只有当己方定约被加倍时可用'}
              className="inline-flex h-[26px] items-center justify-center rounded-lg border border-line bg-surface text-[12.5px] font-bold text-danger transition-colors hover:border-danger/50 hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:border-line disabled:hover:bg-surface"
            >
              XX
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
