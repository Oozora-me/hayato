'use client';

import { Calculator, EyeOff, LoaderCircle, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react';
import {
  DD_ROWS,
  DD_SEATS,
  ddRowBest,
  ddTricks,
  formatParContract,
  formatParScore,
} from '@/lib/core/dd';
import { resolveContract, resolveResult } from '@/lib/core/board';
import { DENOM_LABEL } from '@/lib/core/auction';
import { formatDelta } from '@/lib/core/play-line';
import { RED_SUITS } from '@/lib/core/cards';
import { useBoardDd } from '@/lib/client/use-board-dd';
import type { Board, DdResult, Denom, Seat } from '@/lib/core/types';
import { contractFromDdCell, type DdContractPick } from '@/lib/core/assumed-contract';
import { nextSeat } from '@/lib/core/cards';

interface DdPanelProps {
  board: Board;
  large?: boolean;
  /** 有手牌被遮挡：隐藏全部双明手结果，直到取消遮挡 */
  masked?: boolean;
  /** 点击墩数格子：按该定约直接开始出牌分析 */
  onPickContract?: (pick: DdContractPick) => void;
}

function suitClass(denom: Denom): string {
  if (denom === 'NT') return 'text-ink-2';
  return RED_SUITS.has(denom) ? 'text-suit-red' : 'text-suit-black';
}

function DdGrid({ board, result, onPickContract }: { board: Board; result: DdResult; onPickContract?: (pick: DdContractPick) => void }) {
  const resolved = resolveContract(board);
  const declarer = resolved.declarer;
  const contract = resolved.contract;

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface">
      <table className="w-full border-collapse text-center">
        <thead>
          <tr className="bg-surface-2/80">
            <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">定约</th>
            {DD_SEATS.map((seat) => (
              <th key={seat} className="px-2 py-2.5 text-sm font-semibold text-ink">
                {seat}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DD_ROWS.map((denom) => {
            const best = ddRowBest(result.table, denom);
            const rowActive = contract?.denom === denom;
            return (
              <tr key={denom} className={`border-t border-line/70 ${rowActive ? 'bg-primary-soft/45' : ''}`}>
                <td className={`px-3 py-2 text-left text-[15px] font-semibold ${suitClass(denom)}`}>
                  {denom === 'NT' ? 'NT' : `${DENOM_LABEL[denom]}`}
                </td>
                {DD_SEATS.map((seat) => {
                  const value = ddTricks(result.table, denom, seat);
                  const isBest = value === best.max;
                  const isContractCell = rowActive && declarer === seat;
                  const cellCls = `tnum mx-auto flex h-8 w-9 items-center justify-center rounded-lg text-[15px] transition-colors ${
                    isContractCell
                      ? 'bg-primary text-primary-ink font-bold shadow-sm'
                      : isBest
                        ? 'bg-gold-soft text-ink font-semibold'
                        : 'text-ink-2'
                  }`;
                  if (onPickContract) {
                    const assumed = contractFromDdCell({ denom, declarer: seat, tricks: value });
                    const lead = nextSeat(seat);
                    return (
                      <td key={seat} className="px-1.5 py-1.5">
                        <button
                          type="button"
                          data-dd-denom={denom}
                          data-dd-seat={seat}
                          onClick={() => onPickContract({ denom, declarer: seat, tricks: value })}
                          className={`${cellCls} cursor-pointer ring-0 hover:bg-gold hover:text-[#241a08] hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60`}
                          title={`以 ${assumed.level}${DENOM_LABEL[denom]} 开始出牌分析（${seat} 主打，首攻 ${lead}）`}
                          aria-label={`以 ${assumed.level}${DENOM_LABEL[denom]} 开始出牌分析，${seat} 主打，首攻 ${lead}`}
                        >
                          {value}
                        </button>
                      </td>
                    );
                  }
                  return (
                    <td key={seat} className="px-1.5 py-1.5">
                      <span
                        className={cellCls}
                        title={isContractCell ? '当前定约与庄家' : undefined}
                      >
                        {value}
                      </span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line/70 bg-surface-2/40 px-3.5 py-2 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-gold-soft ring-1 ring-gold/40" /> 该定约最佳庄家
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-primary" /> 当前定约
        </span>
      </div>
    </div>
  );
}

export function DdPanel({ board, large = false, masked = false, onPickContract }: DdPanelProps) {
  // 遮挡手牌时暂停自动求解，避免后台计算/闪出结果；取消遮挡后自动恢复
  const dd = useBoardDd(board, { auto: !masked });
  const resolved = resolveContract(board);
  const resultInfo = resolveResult(board);

  if (masked) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-5 py-10 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-gold">
          <EyeOff size={20} />
        </span>
        <div>
          <div className="text-sm font-medium text-ink">手牌遮挡中，已隐藏双明手结果</div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
            牌桌上仍有玩家手牌被遮挡时，不展示双明手墩数表、最佳定约与得分；在牌桌右下角取消遮挡后会自动恢复。
          </p>
        </div>
      </div>
    );
  }

  if (dd.status === 'unavailable') {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-5 py-10 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-2 text-muted">
          <Calculator size={20} />
        </span>
        <div>
          <div className="text-sm font-medium text-ink">牌型不完整，暂时无法计算</div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
            双明手需要四家各 13 张、共 52 张不重复的完整牌型。请先点击「编辑牌局」补全牌型。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`space-y-4 ${large ? 'text-[15px]' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[12.5px] text-muted">
          {dd.status === 'solving' && (
            <>
              <LoaderCircle size={14} className="shrink-0 animate-spin-slow text-gold" />
              <span className="truncate">双明手求解中…</span>
            </>
          )}
          {dd.status === 'done' && dd.result && (
            <>
              <Sparkles size={14} className="shrink-0 text-gold" />
              <span className="truncate">
                双明手已求解 · <span className="tnum">{dd.result.ms} ms</span>
              </span>
            </>
          )}
          {dd.status === 'error' && (
            <>
              <TriangleAlert size={14} className="shrink-0 text-danger" />
              <span className="truncate text-danger">{dd.error ?? '求解失败'}</span>
            </>
          )}
          {dd.status === 'idle' && <span>尚未求解</span>}
        </div>
        <button
          type="button"
          onClick={dd.solve}
          disabled={dd.status === 'solving'}
          className="btn-icon-bordered h-8 w-8 shrink-0"
          title="重新计算（使用浏览器本地 WASM 引擎）"
          aria-label="重新计算双明手"
        >
          <RefreshCw size={14} className={dd.status === 'solving' ? 'animate-spin-slow' : ''} />
        </button>
      </div>

      {dd.result ? (
        <>
          <DdGrid board={board} result={dd.result} onPickContract={onPickContract} />
          {onPickContract && (
            <p className="-mt-2 px-1 text-[11.5px] leading-relaxed text-muted">
              点任意墩数格子即可按该定约直接开始出牌分析（行=将牌，列=庄家，首攻自动为庄家左手）。
            </p>
          )}
          <DdInsight board={board} result={dd.result} large={large} />
          <ParCard result={dd.result} large={large} />
          <div className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1 pt-0.5 text-[11px] text-muted">
            <span>双明手引擎：</span>
            <a
              href="https://www.npmjs.com/package/bridge-dds"
              target="_blank"
              rel="noreferrer"
              className="underline decoration-line underline-offset-2 hover:text-primary"
              title="DDS（Double Dummy Solver，Bo Haglund 等）的 WASM 移植 bridge-dds，在本机浏览器内求解"
            >
              DDS · bridge-dds（WASM）
            </a>
          </div>
        </>
      ) : dd.status === 'error' ? (
        <div className="rounded-2xl border border-danger/30 bg-danger-soft/60 px-4 py-4 text-[13px] leading-relaxed text-danger">
          {dd.error ?? '双明手求解失败'}
          <button type="button" onClick={dd.solve} className="ml-2 underline underline-offset-2">
            重试
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="skeleton h-10 rounded-xl" />
          <div className="skeleton h-52 rounded-2xl" />
          <div className="skeleton h-20 rounded-2xl" />
        </div>
      )}
    </div>
  );
}

function DdInsight({ board, result, large }: { board: Board; result: DdResult; large?: boolean }) {
  const resolved = resolveContract(board);
  const actual = resolveResult(board);
  if (!resolved.contract || !resolved.declarer) return null;
  const tricks = ddTricks(result.table, resolved.contract.denom, resolved.declarer);
  const target = resolved.contract.level + 6;
  const delta = tricks - target;
  const made = delta >= 0;
  const contractLabel = `${resolved.contract.level}${DENOM_LABEL[resolved.contract.denom]}${
    resolved.contract.doubled === 2 ? 'XX' : resolved.contract.doubled === 1 ? 'X' : ''
  }`;

  return (
    <div className={`rounded-2xl border px-3.5 py-2.5 ${made ? 'border-success/30 bg-success-soft/55' : 'border-danger/25 bg-danger-soft/45'}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-2">
        <span className="font-semibold text-ink">定约 {contractLabel}</span>
        <span className="text-muted">{resolved.declarer} 主打</span>
        <span className="ml-auto inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className="text-muted">双明手</span>
          <span className="tnum font-semibold text-ink">{tricks}/{target}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              made ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
            }`}
          >
            {formatDelta(delta)}
          </span>
        </span>
      </div>
      {actual.tricks !== null && (
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-muted">
          <span>实战</span>
          <span className="tnum font-semibold text-ink-2">{formatDelta(actual.tricks - target)}</span>
          <span>({actual.tricks} 墩)</span>
          {actual.tricks !== tricks && (
            <span className="font-medium text-gold">· 较双明手 {formatDelta(actual.tricks - tricks)}</span>
          )}
        </div>
      )}
      {large && <div className="mt-1 text-[12.5px] text-muted">双明手 = 四家明牌、最优攻防下的理论结果。</div>}
    </div>
  );
}

function ParCard({ result, large }: { result: DdResult; large?: boolean }) {
  const contracts = result.par.contracts.map(formatParContract);
  const scoreNS = result.par.score;
  const passOut = contracts.every((c) => /^pass$/i.test(c)) || contracts.length === 0;
  return (
    <div className="relative rounded-2xl border border-gold/35 bg-gradient-to-br from-gold-soft/70 via-surface to-surface px-4 py-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="eyebrow">
            <span className="group/par relative inline-flex items-center gap-1">
              最佳定约 · PAR
              <span
                data-no-tooltip
                className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-current text-[10px] font-bold leading-none"
                title="PAR（Par score / Par contract，标准定约）：双方都采用最优叫牌与攻防时，这副牌的理论最终定约与得分"
              >
                ?
              </span>
              <span className="pointer-events-none absolute left-0 top-full z-30 mt-2 w-64 rounded-xl border border-line bg-surface px-3 py-2 text-left text-[11.5px] font-normal normal-case leading-relaxed tracking-normal text-ink-2 opacity-0 shadow-[var(--shadow-float)] transition-opacity duration-150 group-hover/par:opacity-100 group-focus-within/par:opacity-100">
                PAR 即 Par score / Par contract（标准定约）：双方都采用最优叫牌与攻防时，这副牌的理论最终定约与得分。
              </span>
            </span>
          </div>
          <div className={`mt-1.5 font-display font-bold tracking-tight text-ink ${large ? 'text-4xl' : 'text-[28px]'} leading-none`}>
            {passOut ? 'Pass Out' : formatParScore(scoreNS)}
          </div>
        </div>
        <span className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/40 bg-surface/70 text-gold">
          <Sparkles size={18} />
        </span>
      </div>
      {!passOut && contracts.length > 0 && (
        <>
          <div className="mt-3.5 flex flex-wrap gap-2">
            {contracts.map((c) => (
              <span key={c} className="inline-flex items-center rounded-full border border-gold/40 bg-surface px-3 py-1 text-[13px] font-medium text-ink">
                {c}
              </span>
            ))}
          </div>
          <div className="mt-2 text-[11.5px] leading-relaxed text-muted">
            读法：定约 + 主打方 ± 超/宕墩数。例：「3NT NS +2」= NS 主打 3NT、超 2 墩（11 墩），NS 得 {scoreNS > 0 ? `+${scoreNS}` : scoreNS} 分。
          </div>
        </>
      )}
    </div>
  );
}
