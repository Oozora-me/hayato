'use client';

import { MessageSquareText } from 'lucide-react';
import { callLabel, isBidCall, parseBidCall } from '@/lib/core/auction';
import { deriveContract } from '@/lib/core/auction';
import { formatContract, DENOM_LABEL } from '@/lib/core/auction';
import { SEATS, SEAT_FULL_NAME, SEAT_INDEX } from '@/lib/core/cards';
import type { AuctionCall, Board, Seat } from '@/lib/core/types';

interface AuctionPanelProps {
  board: Board;
  large?: boolean;
}

const COL_ORDER: Seat[] = ['W', 'N', 'E', 'S'];

function callClass(call: string): string {
  if (call === 'Pass' || call === 'AP') return 'text-muted font-medium';
  if (call === 'X' || call === 'XX') return 'text-danger font-bold';
  return 'text-ink font-semibold';
}

interface Cell {
  call?: AuctionCall;
  index: number;
}

function buildRows(calls: AuctionCall[], start: Seat): Cell[][] {
  const rows: Cell[][] = [];
  let idx = 0;
  let first = true;
  while (idx < calls.length) {
    const row: Cell[] = [];
    const startCol = first ? SEAT_INDEX[start] : 0;
    first = false;
    for (let col = 0; col < 4; col += 1) {
      if (col < startCol) {
        row.push({ index: -1 });
      } else if (idx < calls.length) {
        row.push({ call: calls[idx], index: idx });
        idx += 1;
      } else {
        row.push({ index: -1 });
      }
    }
    rows.push(row);
  }
  return rows;
}

export function AuctionPanel({ board, large = false }: AuctionPanelProps) {
  const calls = board.auction;
  const start = board.auctionStart;
  const derived = deriveContract(calls, start);
  const rows = buildRows(calls, start);

  if (calls.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-5 py-10 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted">
          <MessageSquareText size={20} />
        </span>
        <div>
          <div className="text-sm font-medium text-ink">暂无叫牌记录</div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">点击顶部「编辑牌局 → 叫牌」录入叫牌过程，合约与庄家会自动推导。</p>
        </div>
      </div>
    );
  }

  const noteItems = calls
    .map((c, i) => ({ call: c, index: i, seat: SEATS[(SEAT_INDEX[start] + i) % 4]! }))
    .filter((x) => x.call.note);

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="bg-surface-2/80">
              {COL_ORDER.map((seat) => {
                const isDealer = seat === start;
                return (
                  <th key={seat} className="relative px-2 py-2.5 text-center">
                    <span className={`inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.14em] ${isDealer ? 'text-gold' : 'text-muted'}`}>
                      {seat}
                      {isDealer && <span className="h-1.5 w-1.5 rounded-full bg-gold" title={`${SEAT_FULL_NAME[seat]}开叫`} />}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => (
              <tr key={ri} className="border-t border-line/70">
                {row.map((cell, ci) => {
                  const call = cell.call;
                  const bid = call ? parseBidCall(call.call) : null;
                  return (
                    <td key={ci} className="relative px-1.5 py-0.5 text-center">
                      {call ? (
                        <span
                          className={`group inline-flex items-baseline justify-center gap-0.5 rounded-lg px-2 py-1.5 leading-none ${callClass(call.call)} ${
                            large ? 'text-[19px]' : 'text-[16px]'
                          } ${call.note ? 'cursor-help bg-gold-soft/60' : ''}`}
                          title={call.note ? `注释：${call.note}` : undefined}
                        >
                          {bid ? (
                            <>
                              {bid.level}
                              <span className={bid.denom === 'S' || bid.denom === 'C' ? 'text-suit-black' : bid.denom === 'NT' ? 'text-primary' : 'text-suit-red'}>
                                {DENOM_LABEL[bid.denom]}
                              </span>
                            </>
                          ) : (
                            callLabel(call.call)
                          )}
                          {call.suffix && <sup className="ml-0.5 text-[10px] font-bold text-gold">{call.suffix}</sup>}
                          {call.note && <MessageSquareText size={11} className="ml-0.5 text-gold" aria-hidden />}
                        </span>
                      ) : (
                        <span className="block h-8" />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-2/50 px-4 py-3">
          <span className="text-[12px] text-muted">
            {SEAT_FULL_NAME[start]}开叫 · 共 {calls.length} 个叫品
          </span>
          {derived ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-2">
              叫牌结果
              <span className="rounded-full bg-primary px-2.5 py-0.5 text-[13px] font-semibold text-primary-ink">
                {formatContract({ level: derived.level, denom: derived.denom, doubled: derived.doubled })} · {derived.declarer}
              </span>
            </span>
          ) : (
            <span className="chip">全部 Pass</span>
          )}
        </div>
      </div>

      {noteItems.length > 0 && (
        <div>
          <div className="eyebrow mb-2">叫牌注释</div>
          <ul className="space-y-2">
            {noteItems.map(({ call, seat, index }) => {
              const bid = isBidCall(call.call) ? parseBidCall(call.call) : null;
              return (
                <li key={index} className="flex gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13.5px] leading-relaxed">
                  <span className="shrink-0 font-semibold text-ink">
                    {seat} {bid ? `${bid.level}${DENOM_LABEL[bid.denom]}` : callLabel(call.call)}
                  </span>
                  <span className="text-ink-2">{call.note}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
