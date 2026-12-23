'use client';

import { Calculator, LoaderCircle, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react';
import {
  DD_ROWS,
  DD_SEATS,
  ddRowBest,
  ddTricks,
  formatParContract,
  formatParScore,
} from '@/lib/core/dd';
import { resolveContract, resolveResult, vulnerabilityOf } from '@/lib/core/board';
import { DENOM_LABEL, VULNERABILITY_TEXT } from '@/lib/core/auction';
import { RED_SUITS } from '@/lib/core/cards';
import { useBoardDd } from '@/lib/client/use-board-dd';
import type { Board, DdResult, Denom, Seat } from '@/lib/core/types';

interface DdPanelProps {
  board: Board;
  large?: boolean;
}

function suitClass(denom: Denom): string {
  if (denom === 'NT') return 'text-ink-2';
  return RED_SUITS.has(denom) ? 'text-suit-red' : 'text-suit-black';
}

function vulSeats(vul: ReturnType<typeof vulnerabilityOf>): Set<Seat> {
  if (vul === 'All') return new Set<Seat>(['N', 'E', 'S', 'W']);
  if (vul === 'None') return new Set<Seat>();
  return new Set<Seat>(vul === 'NS' ? ['N', 'S'] : ['E', 'W']);
}

function DdGrid({ board, result }: { board: Board; result: DdResult }) {
  const resolved = resolveContract(board);
  const vul = vulnerabilityOf(board);
  const vset = vulSeats(vul);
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
                <span className="inline-flex items-center gap-1">
                  {vset.has(seat) && <span className="inline-block h-1.5 w-1.5 rounded-full bg-danger" aria-label="有局" />}
                  {seat}
                </span>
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
                  return (
                    <td key={seat} className="px-1.5 py-1.5">
                      <span
                        className={`tnum mx-auto flex h-8 w-9 items-center justify-center rounded-lg text-[15px] transition-colors ${
                          isContractCell
                            ? 'bg-primary text-primary-ink font-bold shadow-sm'
                            : isBest
                              ? 'bg-gold-soft text-ink font-semibold'
                              : 'text-ink-2'
                        }`}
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
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line/70 bg-surface-2/40 px-3.5 py-2.5 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-gold-soft ring-1 ring-gold/40" /> 该定约最佳庄家
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-primary" /> 当前定约
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-danger" /> 有局方
        </span>
        <span className="ml-auto">局况：{VULNERABILITY_TEXT[vul]}</span>
      </div>
    </div>
  );
}

export function DdPanel({ board, large = false }: DdPanelProps) {
  const dd = useBoardDd(board);
  const resolved = resolveContract(board);
  const resultInfo = resolveResult(board);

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
        <div className="flex items-center gap-2 text-[13px] text-muted">
          {dd.status === 'solving' && (
            <>
              <LoaderCircle size={15} className="animate-spin-slow text-gold" />
              <span>正在求解双明手…</span>
            </>
          )}
          {dd.status === 'done' && dd.result && (
            <>
              <Sparkles size={15} className="text-gold" />
              <span>
                已由本机完成求解 · {dd.result.ms} ms{typeof dd.result.ms === 'number' ? ' · 结果已缓存' : ''}
              </span>
            </>
          )}
          {dd.status === 'error' && (
            <>
              <TriangleAlert size={15} className="text-danger" />
              <span className="text-danger">{dd.error ?? '求解失败'}</span>
            </>
          )}
          {dd.status === 'idle' && <span>尚未求解</span>}
        </div>
        <button
          type="button"
          onClick={dd.solve}
          disabled={dd.status === 'solving'}
          className="btn btn-sm btn-surface"
          title="重新求解（使用浏览器本地 WASM 引擎）"
        >
          <RefreshCw size={13} className={dd.status === 'solving' ? 'animate-spin-slow' : ''} />
          重新计算
        </button>
      </div>

      {dd.result ? (
        <>
          <DdGrid board={board} result={dd.result} />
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
    <div className={`rounded-2xl border px-4 py-3.5 ${made ? 'border-success/30 bg-success-soft/60' : 'border-danger/25 bg-danger-soft/50'}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm leading-relaxed text-ink">
        <span className="font-semibold">当前定约 {contractLabel}</span>
        <span className="text-ink-2">由 {resolved.declarer} 主打：双明手可赢</span>
        <span className="tnum font-display text-xl font-bold">{tricks}</span>
        <span className="text-ink-2">墩，需要 {target} 墩，</span>
        <span className={`font-semibold ${made ? 'text-success' : 'text-danger'}`}>
          {delta === 0 ? '刚好做成（=）' : delta > 0 ? `超 ${delta} 墩（+${delta}）` : `差 ${-delta} 墩（${delta}）`}
        </span>
        {actual.tricks !== null && (
          <span className="text-muted">
            ；实战结果 {actual.tricks} 墩（{actual.tricks === tricks ? '与双明手一致' : `少 ${tricks - actual.tricks} 墩`}）
          </span>
        )}
      </div>
      {large && <div className="mt-1 text-[12.5px] text-muted">双明手假设四家明牌、最优攻防下的理论墩数。</div>}
    </div>
  );
}

function ParCard({ result, large }: { result: DdResult; large?: boolean }) {
  const contracts = result.par.contracts.map(formatParContract);
  const scoreNS = result.par.score;
  const passOut = contracts.every((c) => /^pass$/i.test(c)) || contracts.length === 0;
  return (
    <div className="relative overflow-hidden rounded-2xl border border-gold/35 bg-gradient-to-br from-gold-soft/70 via-surface to-surface px-4 py-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="eyebrow">最佳定约 · PAR</div>
          <div className={`mt-1.5 font-display font-bold tracking-tight text-ink ${large ? 'text-4xl' : 'text-[28px]'} leading-none`}>
            {passOut ? 'Pass Out' : formatParScore(scoreNS)}
          </div>
          <div className="mt-1.5 text-[12px] text-muted">按标准叫牌与最优坐庄/防守推算的双方理论结果</div>
        </div>
        <span className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/40 bg-surface/70 text-gold">
          <Sparkles size={18} />
        </span>
      </div>
      {!passOut && contracts.length > 0 && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          {contracts.map((c) => (
            <span key={c} className="inline-flex items-center rounded-full border border-gold/40 bg-surface px-3 py-1 text-[13px] font-medium text-ink">
              {c}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
