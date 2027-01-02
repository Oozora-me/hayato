'use client';

import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { AUCTION_COLUMNS, callLabel, parseBidCall, DENOM_LABEL } from '@/lib/core/auction';
import { SEAT_FULL_NAME } from '@/lib/core/cards';
import type { Seat } from '@/lib/core/types';

export interface AuctionTableItem {
  /** 叫品：P / X / XX / 1C..7NT（也接受 Pass） */
  call: string;
  alert?: boolean;
  mode?: string;
  /** 原始决策下标，用于点击回传；缺省用数组下标 */
  index?: number;
}

interface AuctionTableProps {
  calls: AuctionTableItem[];
  dealer: Seat;
  large?: boolean;
  selectedIndex?: number | null;
  onCellClick?: (index: number, event: ReactMouseEvent<HTMLButtonElement>) => void;
  footerLeft?: ReactNode;
  footerRight?: ReactNode;
  emptyText?: string;
  testId?: string;
}

function callClass(call: string): string {
  if (call === 'Pass' || call === 'P' || call === 'AP') return 'text-muted font-medium';
  if (call === 'X' || call === 'XX') return 'text-danger font-bold';
  return 'text-ink font-semibold';
}

interface Cell {
  item: AuctionTableItem;
  index: number;
}

/** 把线性叫品序列排成 W N E S 四列（与牌局详情页 AuctionPanel 一致） */
function buildRows(calls: AuctionTableItem[], dealer: Seat): Array<Array<Cell | null>> {
  const rows: Array<Array<Cell | null>> = [];
  if (calls.length === 0) return rows;
  const startCol = Math.max(0, AUCTION_COLUMNS.indexOf(dealer));
  let idx = 0;
  let first = true;
  while (idx < calls.length) {
    const row: Array<Cell | null> = [];
    const rowStart = first ? startCol : 0;
    first = false;
    for (let col = 0; col < 4; col += 1) {
      if (col < rowStart || idx >= calls.length) {
        row.push(null);
      } else {
        const item = calls[idx]!;
        row.push({ item, index: item.index ?? idx });
        idx += 1;
      }
    }
    rows.push(row);
  }
  return rows;
}

function CallFace({ call, large }: { call: string; large: boolean }) {
  const normalized = call === 'P' ? 'Pass' : call;
  const bid = parseBidCall(normalized);
  const size = large ? 'text-[19px]' : 'text-[16px]';
  return (
    <>
      {bid ? (
        <span className={`inline-flex items-baseline leading-none ${size}`}>
          {bid.level}
          <span
            className={
              bid.denom === 'S' || bid.denom === 'C'
                ? 'text-suit-black'
                : bid.denom === 'NT'
                  ? 'text-primary'
                  : 'text-suit-red'
            }
          >
            {DENOM_LABEL[bid.denom]}
          </span>
        </span>
      ) : (
        <span className={`leading-none ${size}`}>{callLabel(normalized)}</span>
      )}
    </>
  );
}

export function AuctionTable({
  calls,
  dealer,
  large = false,
  selectedIndex = null,
  onCellClick,
  footerLeft,
  footerRight,
  emptyText = '等待叫牌…',
  testId,
}: AuctionTableProps) {
  const rows = buildRows(calls, dealer);
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface" data-testid={testId}>
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr className="bg-surface-2/80">
            {AUCTION_COLUMNS.map((seat) => {
              const isDealer = seat === dealer;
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
          {rows.length === 0 ? (
            <tr className="border-t border-line/70">
              <td colSpan={4} className="px-3 py-6 text-center text-[13px] text-muted">{emptyText}</td>
            </tr>
          ) : rows.map((row, ri) => (
            <tr key={ri} className="border-t border-line/70">
              {row.map((cell, ci) => (
                <td key={ci} className="relative px-1.5 py-0.5 text-center">
                  {cell ? (
                    onCellClick ? (
                      <button
                        type="button"
                        data-testid={`auction-cell-${cell.index}`}
                        onClick={(e) => onCellClick(cell.index, e)}
                        aria-label={`${AUCTION_COLUMNS[ci]} ${callLabel(cell.item.call === 'P' ? 'Pass' : cell.item.call)} 查看说明`}
                        aria-expanded={selectedIndex === cell.index}
                        className={`group relative inline-flex items-center justify-center gap-0.5 rounded-lg px-2 py-1.5 leading-none transition ${callClass(cell.item.call)} ${
                          selectedIndex === cell.index
                            ? 'bg-primary/10 ring-1 ring-primary/30'
                            : 'hover:bg-surface-2'
                        }`}
                      >
                        <CallFace call={cell.item.call} large={large} />
                        {cell.item.alert && (
                          <span
                            className="absolute -right-1.5 -top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-amber-500/50 bg-amber-50 text-[9px] font-bold leading-none text-amber-700 shadow-sm ring-1 ring-surface"
                            aria-label="Alert"
                            title="Alert：非自然叫"
                          >
                            A
                          </span>
                        )}
                        {(cell.item.mode === 'fallback' || cell.item.mode === 'undiscussed') && (
                          <span className="absolute -left-0.5 -top-1 text-[9px] font-bold leading-none text-amber-600" title="兜底/未定义">*</span>
                        )}
                      </button>
                    ) : (
                      <span className={`inline-flex items-center justify-center gap-0.5 rounded-lg px-2 py-1.5 leading-none ${callClass(cell.item.call)}`}>
                        <CallFace call={cell.item.call} large={large} />
                      </span>
                    )
                  ) : (
                    <span className="block h-8" />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-2/50 px-4 py-3">
        <span className="text-[12px] text-muted">{footerLeft}</span>
        {footerRight}
      </div>
    </div>
  );
}
