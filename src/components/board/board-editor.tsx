'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Eraser,
  FileText,
  LayoutGrid,
  Lock,
  MessageSquareText,
  Play as PlayIcon,
  Plus,
  Shuffle,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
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
import { cloneBoard, dealerOf, getTag, resolveContract, resolveResult, vulnerabilityOf, withTag } from '@/lib/core/board';
import { buildPlayLine, resolvePlay, type ResolvedPlayStep } from '@/lib/core/play-line';
import {
  RANKS,
  RANK_LABEL,
  RED_SUITS,
  SEATS,
  SEAT_FULL_NAME,
  SEAT_INDEX,
  SEAT_NAME,
  SUITS,
  SUIT_SYMBOL,
  addCardToHand,
  countHcp,
  dealCards,
  emptyHands,
  fullDeck,
  handCount,
  missingCards,
  nextSeat,
  parseDeal,
  randomDeal,
  removeCardFromHand,
  seatAtTurn,
  shapeOf,
  sortSuitRanks,
  validateDeal,
} from '@/lib/core/cards';
import type { AuctionCall, Board, Denom, Rank, Seat } from '@/lib/core/types';

type EditorTab = 'deal' | 'auction' | 'play' | 'tags';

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

/** 牌局编辑器：牌型 / 叫牌 / 打牌 / 标签，所有修改实时回传父组件 */
export function BoardEditor({ board, onChange, className = '' }: BoardEditorProps) {
  const [tab, setTab] = useState<EditorTab>('deal');
  // 修改叫牌/定约/庄家导致庄家变化时，若还没有出牌记录，自动把首攻方位同步为庄家左手
  const emitChange = (next: Board) => {
    if (next.play.length === 0) {
      const nextStart = derivedPlayStart(next);
      if (nextStart !== derivedPlayStart(board)) {
        onChange({ ...next, playStart: nextStart });
        return;
      }
    }
    onChange(next);
  };
  const tabs: { key: EditorTab; label: string; icon: typeof LayoutGrid; hint: string }[] = [
    { key: 'deal', label: '牌型', icon: LayoutGrid, hint: board.hasDeal ? `${dealCards(board.deal).length} 张` : '未录入' },
    { key: 'auction', label: '叫牌', icon: MessageSquareText, hint: `${board.auction.length}` },
    { key: 'play', label: '打牌', icon: PlayIcon, hint: `${resolvePlay(board).cards.length}` },
    { key: 'tags', label: '标签', icon: FileText, hint: '' },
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
        {tab === 'play' && <PlayEditor board={board} onChange={emitChange} />}
        {tab === 'tags' && <TagsEditor board={board} onChange={emitChange} />}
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

/* ============================== 打牌编辑 ============================== */

function PlayEditor({ board, onChange }: EditorProps) {
  const parsed = useMemo(() => resolvePlay(board), [board]);
  const ordered = parsed.cards;
  const total = ordered.length;
  const linePosition = useMemo(() => buildPlayLine(board, ordered), [board, ordered]);
  const toPlaySeat = linePosition.toPlay;
  const completeDeal = board.hasDeal && validateDeal(board.deal).length === 0;

  const baseCards = useMemo(() => (completeDeal ? dealCards(board.deal) : fullDeck()), [completeDeal, board.deal]);
  const played = useMemo(() => new Set(ordered), [ordered]);
  const remaining = useMemo(() => baseCards.filter((c) => !played.has(c)), [baseCards, played]);
  const playable = completeDeal ? linePosition.legal : remaining;
  const remainingBySuit = SUITS.map((suit) => ({
    suit,
    cards: playable
      .filter((c) => c[0] === suit)
      .sort((a, b) => RANKS.indexOf(a[1] as Rank) - RANKS.indexOf(b[1] as Rank)),
  })).filter((g) => g.cards.length > 0);

  const resolvedResult = resolveResult(board);

  /** 按原记录习惯（固定方位列 / 出牌顺序）把出牌序列还原为 board.play tokens */
  const rebuildTokens = (steps: ResolvedPlayStep[]): Board['play'] => {
    if (steps.length === 0) return [];
    if (parsed.convention === 'columns') {
      const trickCount = Math.ceil(steps.length / 4);
      const tokens: Board['play'] = Array.from({ length: trickCount * 4 }, () => ({ card: null }));
      const startIdx = SEAT_INDEX[board.playStart];
      for (const step of steps) {
        const col = (SEAT_INDEX[step.seat] - startIdx + 4) % 4;
        tokens[step.trickIndex * 4 + col] = step.token?.card ? step.token : { card: step.card };
      }
      return tokens;
    }
    return steps.map((step) => (step.token?.card ? step.token : { card: step.card }));
  };

  const commit = (mutate: (b: Board) => void) => {
    const next = cloneBoard(board);
    mutate(next);
    onChange(next);
  };
  const addCard = (card: string) => {
    const step: ResolvedPlayStep = {
      seat: toPlaySeat,
      card,
      tokenIndex: -1,
      trickIndex: Math.floor(total / 4),
      token: { card },
    };
    const tokens = rebuildTokens([...parsed.steps, step]);
    commit((b) => void (b.play = tokens));
  };
  const undoLast = () => commit((b) => void (b.play = rebuildTokens(parsed.steps.slice(0, -1))));
  const truncateAt = (index: number) => commit((b) => void (b.play = rebuildTokens(parsed.steps.slice(0, index))));
  const clearPlay = () => commit((b) => void (b.play = []));

  interface Cell {
    seat: Seat | null;
    card: string | null;
    stepIndex: number | null;
  }
  const rows = useMemo<Cell[][]>(() => {
    const trickCount = Math.min(13, Math.floor(total / 4) + (total % 4 > 0 || total < 52 ? 1 : 0));
    const out: Cell[][] = [];
    for (let t = 0; t < trickCount; t += 1) {
      const trick = parsed.tricks[t];
      const cells: Cell[] = [];
      if (trick) {
        for (let j = 0; j < 4; j += 1) {
          const step = trick.steps[j];
          if (step) {
            cells.push({ seat: step.seat, card: step.card, stepIndex: parsed.steps.indexOf(step) });
          } else {
            cells.push({ seat: nextSeat(trick.leader, j), card: null, stepIndex: null });
          }
        }
      } else {
        let leader: Seat | null = null;
        if (t === 0) leader = board.playStart;
        else {
          const prev = parsed.tricks[t - 1];
          if (prev?.complete && prev.winner) leader = prev.winner;
        }
        for (let j = 0; j < 4; j += 1) {
          cells.push({ seat: leader ? nextSeat(leader, j) : null, card: null, stepIndex: null });
        }
      }
      out.push(cells);
    }
    return out;
  }, [parsed, total, board.playStart]);

  const fullTricks = Math.floor(total / 4);
  const partial = total % 4;

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-[12.5px] text-muted">
          首攻方位
          <SelectField
            value={board.playStart}
            onChange={(e) => onChange({ ...board, playStart: e.target.value as Seat })}
            wrapperClassName="inline-flex items-center"
            className="rounded-lg border border-line bg-surface pl-2 pr-7 py-1.5 text-[13px] text-ink focus:border-gold focus:outline-none"
            title="选择首攻方位"
          >
            {SEATS.map((s) => (
              <option key={s} value={s}>
                {s} · {SEAT_NAME[s]}家
              </option>
            ))}
          </SelectField>
        </label>
        <div className="flex items-center gap-1.5">
          <button type="button" className="btn btn-sm btn-surface" onClick={undoLast} disabled={total === 0}>
            撤销最后一张
          </button>
          <button type="button" className="btn btn-sm btn-danger" onClick={clearPlay} disabled={total === 0}>
            清空出牌
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2.5 text-[12.5px]">
        {total >= 52 ? (
          <span className="font-medium text-success">13 墩出牌已全部记录。</span>
        ) : (
          <span className="text-muted">
            下一张：{' '}
            <span className="font-semibold text-ink">
              第 {fullTricks + 1} 墩 · 第 {partial + 1} 张 · {toPlaySeat}（{SEAT_NAME[toPlaySeat]}家）
            </span>
          </span>
        )}
        <span className="ml-auto text-muted">
          {resolvedResult.tricks !== null ? (
            <>
              庄家方赢墩：
              <strong className="text-ink tnum">{resolvedResult.tricks}</strong>
              <span className="ml-1 text-[11.5px]">
                （{resolvedResult.source === 'tag' ? '来自 Result 标签' : '由完整出牌推算'}）
              </span>
            </>
          ) : (
            '完整记录 13 墩后自动推算结果'
          )}
        </span>
      </div>

      <div className="space-y-1.5">
        {rows.map((cells, t) => (
          <div key={t} className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2.5 py-1.5">
            <span className="w-10 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-muted">第 {t + 1} 墩</span>
            <div className="grid min-w-0 flex-1 grid-cols-4 gap-1">
              {cells.map((cell, j) => (
                <div key={j} className="flex h-8 items-center gap-1 rounded-lg border border-line/70 px-1.5">
                  <span className="w-3.5 shrink-0 text-[10.5px] font-semibold text-muted">{cell.seat ?? '·'}</span>
                  {cell.card && cell.stepIndex !== null ? (
                    <button
                      type="button"
                      onClick={() => truncateAt(cell.stepIndex!)}
                      className={`inline-flex min-w-0 items-baseline gap-0.5 rounded px-1 py-0.5 text-[13.5px] font-semibold leading-none transition-colors hover:bg-danger-soft hover:text-danger ${
                        RED_SUITS.has(cell.card[0] as never) ? 'text-suit-red' : 'text-suit-black'
                      }`}
                      title="删除这张牌及之后的全部出牌"
                    >
                      {RANK_LABEL[cell.card[1] as Rank]}
                      <span className="text-[0.86em]">{SUIT_SYMBOL[cell.card[0] as 'S' | 'H' | 'D' | 'C']}</span>
                    </button>
                  ) : (
                    <span className="text-[12px] text-muted/40">·</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="text-[11.5px] leading-relaxed text-muted">
        点击已记录的牌张可删除它及其之后的出牌（用于回退重录）；每墩按「上一墩赢家领出」的顺序显示。导入的固定方位列记录会自动换算，保存时保持原记录习惯。
      </p>

      {total < 52 && (
        <div className="rounded-xl border border-line bg-surface-2/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[12.5px] font-semibold text-ink">
              可出的牌 <span className="ml-1 font-normal text-muted tnum">{playable.length} 张</span>
            </div>
            <div className="text-[11.5px] text-muted">
              {completeDeal ? '按跟花规则列出合法出牌' : '牌型不完整，按全副牌减去已出牌列出'}
            </div>
          </div>
          <div className="mt-2.5 space-y-1.5">
            {remainingBySuit.map(({ suit, cards }) => {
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
                      onClick={() => addCard(card)}
                      title={`记录为 ${toPlaySeat} 打出的 ${RANK_LABEL[card[1] as Rank]}${SUIT_SYMBOL[suit]}`}
                    >
                      {RANK_LABEL[card[1] as Rank]}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================== 标签编辑 ============================== */

interface FieldDef {
  name: string;
  label: string;
  type?: 'text' | 'select';
  options?: string[];
  optionLabels?: Record<string, string>;
  placeholder?: string;
  /** null 表示不允许为空（必选）；字符串为「空值」对应的选项文案 */
  emptyLabel?: string | null;
}

const TAG_FIELDS: FieldDef[] = [
  { name: 'Event', label: '赛事', placeholder: '如 2026 USBC 公开组' },
  { name: 'Site', label: '地点', placeholder: '如 Chicago, USA' },
  { name: 'Date', label: '日期', placeholder: '如 2026.04.12' },
  { name: 'Round', label: '轮次', placeholder: '如 Round Robin 3' },
  { name: 'Table', label: '牌桌', placeholder: '如 5' },
  { name: 'Room', label: '房间', placeholder: 'Open / Closed' },
  { name: 'Board', label: '牌号', placeholder: '如 12' },
  { name: 'Scoring', label: '计分方式', placeholder: 'MP / IMP' },
  { name: 'North', label: '北家', placeholder: 'North 牌手' },
  { name: 'South', label: '南家', placeholder: 'South 牌手' },
  { name: 'East', label: '东家', placeholder: 'East 牌手' },
  { name: 'West', label: '西家', placeholder: 'West 牌手' },
  {
    name: 'Dealer',
    label: '发牌',
    type: 'select',
    options: ['N', 'E', 'S', 'W'],
    optionLabels: { N: 'N · 北', E: 'E · 东', S: 'S · 南', W: 'W · 西' },
    emptyLabel: null,
  },
  {
    name: 'Vulnerable',
    label: '局况',
    type: 'select',
    options: ['None', 'NS', 'EW', 'All'],
    optionLabels: { None: '无局 None', NS: '南北有局 NS', EW: '东西有局 EW', All: '双方有局 All' },
    emptyLabel: null,
  },
  {
    name: 'Declarer',
    label: '庄家',
    type: 'select',
    options: ['N', 'E', 'S', 'W'],
    optionLabels: { N: 'N · 北', E: 'E · 东', S: 'S · 南', W: 'W · 西' },
    emptyLabel: '自动推导',
  },
  { name: 'Contract', label: '定约', placeholder: '如 4S、3NTX；留空自动推导' },
  { name: 'Result', label: '结果（赢墩）', placeholder: '如 10；留空自动推算' },
];

const HIDDEN_EXTRA_TAGS = new Set([
  'deal',
  'auction',
  'play',
  'note',
  'optimumscore',
  'optimumresulttable',
  'actiontable',
  'resulttable',
]);

function TagsEditor({ board, onChange }: EditorProps) {
  const known = useMemo(() => new Set(TAG_FIELDS.map((f) => f.name.toLowerCase())), []);
  const extras = Object.keys(board.tags).filter((k) => {
    const lower = k.toLowerCase();
    return !known.has(lower) && !HIDDEN_EXTRA_TAGS.has(lower);
  });
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');

  const derived = deriveContract(board.auction, board.auctionStart);
  const derivedLabel = derived
    ? `${formatContract({ level: derived.level, denom: derived.denom, doubled: derived.doubled })} · 庄家 ${derived.declarer}`
    : board.auction.length > 0
      ? '全部 Pass'
      : '尚无叫牌';

  const addExtra = () => {
    const key = newKey.trim();
    if (!key) return;
    onChange(withTag(board, key, newValue));
    setNewKey('');
    setNewValue('');
  };

  return (
    <div className="space-y-3.5">
      <div className="rounded-xl border border-line bg-surface-2/50 px-3 py-2.5 text-[12px] leading-relaxed text-muted">
        定约与庄家优先取自 <code className="rounded bg-surface px-1 text-ink-2">Contract</code> /{' '}
        <code className="rounded bg-surface px-1 text-ink-2">Declarer</code> 标签，留空时由叫牌自动推导（当前：
        <span className="font-medium text-ink-2">{derivedLabel}</span>）。修改牌号不会自动改动发牌与局况。
      </div>

      <div className="grid grid-cols-1 gap-x-3 gap-y-2.5 sm:grid-cols-2">
        {TAG_FIELDS.map((field) => {
          const raw = getTag(board, field.name) ?? '';
          if (field.type === 'select') {
            const fallback =
              field.name === 'Dealer'
                ? dealerOf(board)
                : field.name === 'Vulnerable'
                  ? vulnerabilityOf(board)
                  : '';
            const value = raw || fallback;
            return (
              <label key={field.name} className="block">
                <span className="label">{field.label}</span>
                <SelectField
                  value={value}
                  onChange={(e) => onChange(withTag(board, field.name, e.target.value))}
                  wrapperClassName="block w-full"
                  className="w-full rounded-lg border border-line bg-surface pl-2.5 pr-8 py-1.5 text-[13px] text-ink focus:border-gold focus:outline-none"
                  title={`选择${field.label}`}
                >
                  {field.emptyLabel !== null && <option value="">{field.emptyLabel ?? '—'}</option>}
                  {field.options?.map((opt) => (
                    <option key={opt} value={opt}>
                      {field.optionLabels?.[opt] ?? opt}
                    </option>
                  ))}
                </SelectField>
              </label>
            );
          }
          return (
            <label key={field.name} className="block">
              <span className="label">
                {field.label} <span className="font-mono text-[10px] text-muted/60">{field.name}</span>
              </span>
              <input
                value={raw}
                onChange={(e) => onChange(withTag(board, field.name, e.target.value))}
                placeholder={field.placeholder}
                className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] text-ink placeholder:text-muted/50 focus:border-gold focus:outline-none"
              />
            </label>
          );
        })}
      </div>

      <div>
        <div className="eyebrow mb-2">扩展标签</div>
        {extras.length === 0 ? (
          <p className="text-[12px] text-muted">没有其他扩展标签。</p>
        ) : (
          <ul className="space-y-1.5">
            {extras.map((key) => (
              <li key={key} className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2.5 py-1.5">
                <span className="w-28 shrink-0 truncate font-mono text-[12px] font-semibold text-ink-2" title={key}>
                  {key}
                </span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink" title={board.tags[key]}>
                  {board.tags[key]}
                </span>
                <button
                  type="button"
                  onClick={() => onChange(withTag(board, key, null))}
                  className="btn-icon h-7 w-7 shrink-0 hover:bg-danger-soft hover:text-danger"
                  title={`删除标签 ${key}`}
                  aria-label={`删除标签 ${key}`}
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="标签名，如 Competition"
            className="h-8 w-36 rounded-lg border border-line bg-surface px-2.5 text-[12.5px] text-ink placeholder:text-muted/50 focus:border-gold focus:outline-none"
          />
          <input
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            placeholder="标签值"
            className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-[12.5px] text-ink placeholder:text-muted/50 focus:border-gold focus:outline-none"
          />
          <button type="button" className="btn btn-sm btn-surface" onClick={addExtra} disabled={!newKey.trim()}>
            <Plus size={13} /> 添加
          </button>
        </div>
      </div>
    </div>
  );
}
