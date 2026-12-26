'use client';

import { useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import { Bot, LoaderCircle, Send, Sparkles, TriangleAlert, UserRound } from 'lucide-react';
import { SelectField } from '@/components/select-field';
import { DENOM_LABEL } from '@/lib/core/auction';
import { resolveContract, vulnerabilityOf } from '@/lib/core/board';
import { SEAT_NAME, SUIT_SYMBOL, cardLabel } from '@/lib/core/cards';
import { DD_ROWS, DD_SEATS, ddTricks, formatParContract, formatParScore } from '@/lib/core/dd';
import { buildPlayLine, outcomeFromScore, formatDelta, playSeats } from '@/lib/core/play-line';
import { serializeBoard } from '@/lib/core/serialize';
import { useBoardDd } from '@/lib/client/use-board-dd';
import { useNextCards } from '@/lib/client/use-next-cards';
import type { Board, Denom, Seat, Suit } from '@/lib/core/types';

interface AiPanelProps {
  board: Board;
  line: string[];
  step: number;
  /** 聊天记录由工作台按牌局持有，切换标签或返回后保留 */
  messages: ChatItem[];
  setMessages: (action: SetStateAction<ChatItem[]>) => void;
}

export interface ChatItem {
  role: 'user' | 'assistant';
  content: string;
}

interface ProviderInfo {
  id: 'zhipu' | 'deepseek';
  label: string;
  model: string;
  configured: boolean;
}

const QUICK_PROMPTS = [
  { label: '点评这副牌', text: '请点评这副牌：叫牌过程是否合理、首攻和做庄（或防守）的关键点是什么，并结合双明手结果说明实战结果如何。' },
  { label: '解释当前这一步', text: '请解释当前局面：现在是第几墩、轮到谁出牌，各候选牌的双明手结果说明什么，最优打法是哪张、为什么。' },
  { label: '给我一个教学提纲', text: '如果我要用这副牌给同学讲 5 分钟，请给出一个简洁的教学提纲：先讲什么、关键问题是什么、结论是什么。' },
];

function fmtContract(board: Board): string {
  const r = resolveContract(board);
  if (!r.contract) return r.passedOut ? '四家 Pass' : '未指定定约';
  const dbl = r.contract.doubled === 2 ? 'XX' : r.contract.doubled === 1 ? 'X' : '';
  const denom = r.contract.denom === 'NT' ? 'NT' : DENOM_LABEL[r.contract.denom];
  return `${r.contract.level}${denom}${dbl} 由 ${r.declarer ?? '—'} 主打`;
}

export function AiPanel({ board, line, step, messages, setMessages }: AiPanelProps) {
  const dd = useBoardDd(board);
  const position = useMemo(() => buildPlayLine(board, line.slice(0, step)), [board, line, step]);
  const resolved = resolveContract(board);
  const contractOk = Boolean(resolved.contract && resolved.declarer);
  const nextCards = useNextCards(board, contractOk && position.legal.length > 0 && !position.allPlayed ? position : null);

  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [defaultProvider, setDefaultProvider] = useState<'zhipu' | 'deepseek'>('zhipu');
  const [provider, setProvider] = useState<'zhipu' | 'deepseek'>('zhipu');
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('bd-ai-provider');
      if (saved === 'zhipu' || saved === 'deepseek') setProvider(saved);
    } catch {
      /* ignore */
    }
    setPrefsLoaded(true);
    fetch('/api/ai/chat', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j: { ok?: boolean; providers?: ProviderInfo[]; defaultProvider?: 'zhipu' | 'deepseek' }) => {
        if (j.ok && j.providers) {
          setProviders(j.providers);
          if (j.defaultProvider) setDefaultProvider(j.defaultProvider);
          try {
            if (!localStorage.getItem('bd-ai-provider') && j.defaultProvider) setProvider(j.defaultProvider);
          } catch {
            /* ignore */
          }
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setError(null);
  }, [board]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy]);

  const context = useMemo(() => {
    const parts: string[] = [];
    const vul = vulnerabilityOf(board);
    const vulText = vul === 'NS' ? '南北有局' : vul === 'EW' ? '东西有局' : vul === 'All' ? '双方有局' : '双方无局';
    parts.push(`定约：${fmtContract(board)}；局况：${vulText}。`);
    if (dd.result) {
      const tableRows = DD_ROWS.map((denom) => {
        const row = DD_SEATS.map((seat) => `${seat}=${ddTricks(dd.result!.table, denom as Denom, seat as Seat)}`).join(' ');
        return `${denom === 'NT' ? 'NT' : SUIT_SYMBOL[denom as Suit]} ${row}`;
      });
      parts.push(`双明手墩数表（每门定约、各座位做庄可得的墩数）：\n${tableRows.join('\n')}`);
      if (dd.result.par?.contracts?.length) {
        parts.push(
          `双明手 PAR：${dd.result.par.contracts.map((p) => formatParContract(p)).join(' / ')}；NS 视角得分 ${formatParScore(dd.result.par.score)}。`,
        );
      }
    }
    if (line.length > 0) {
      parts.push(`实战出牌记录共 ${line.length} 张，讲解位置：已出 ${step} 张。`);
      const seats = playSeats(line, board.playStart, resolved.contract?.denom ?? null);
      const shown = line.slice(0, Math.min(step, line.length)).map((card, i) => `${seats[i] ?? '?'}:${cardLabel(card)}`);
      if (shown.length) parts.push(`已出的牌（按出牌顺序）：${shown.join(' ')}`);
    }
    if (contractOk && position.legal.length > 0 && !position.allPlayed) {
      parts.push(
        `当前轮到 ${position.toPlay}（${SEAT_NAME[position.toPlay]}家）出牌，第 ${Math.floor(position.count / 4) + 1} 墩第 ${(position.count % 4) + 1} 张。`,
      );
      if (nextCards.cards) {
        const scoreMap = new Map(nextCards.cards.map((c) => [c.card, c.score]));
        const contract = resolved.contract!;
        const declarer = resolved.declarer!;
        let bestScore: number | null = null;
        for (const card of position.legal) {
          const s = scoreMap.get(card);
          if (s !== undefined && (bestScore === null || s > bestScore)) bestScore = s;
        }
        const items = position.legal.map((card) => {
          const score = scoreMap.get(card);
          if (score === undefined) return `${cardLabel(card)}：—`;
          const o = outcomeFromScore(position, score, { level: contract.level, declarer });
          return `${cardLabel(card)}：庄家最终 ${o.declarerTricks} 墩（${formatDelta(o.delta)}，目标 ${o.target} 墩）${
            bestScore !== null && score === bestScore ? ' ★出牌方最优' : ''
          }`;
        });
        parts.push(`当前候选牌及双明手结果（按庄家方定约计）：\n${items.join('\n')}`);
      } else if (nextCards.status === 'solving') {
        parts.push('当前候选牌的双明手结果尚在计算中。');
      }
    }
    return parts.join('\n');
  }, [board, dd.result, line, step, resolved, contractOk, position, nextCards.cards, nextCards.status]);

  const activeProvider = providers.find((p) => p.id === provider);
  const providerUnavailable = prefsLoaded && providers.length > 0 && activeProvider && !activeProvider.configured;

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || busy) return;
    setError(null);
    const nextMessages: ChatItem[] = [...messages, { role: 'user', content }];
    setMessages(nextMessages);
    setInput('');
    setBusy(true);
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          boardPbn: serializeBoard(board),
          context,
          messages: nextMessages.slice(-12),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        content?: string;
        message?: string;
        error?: string;
        provider?: string;
        providerLabel?: string;
        fallbackFrom?: { provider: string; label: string; code: string } | null;
      };
      if (!res.ok || !json.ok || !json.content) throw new Error(json.message ?? json.error ?? `调用失败（HTTP ${res.status}）`);
      if (json.fallbackFrom) {
        const reason =
          json.fallbackFrom.code === 'MODEL_BILLING'
            ? '账户余额或额度不足'
            : json.fallbackFrom.code === 'MODEL_AUTH'
              ? '接口鉴权失败'
              : json.fallbackFrom.code === 'MODEL_RATE_LIMITED'
                ? '请求过于频繁'
                : '暂时不可用';
        const toLabel = json.providerLabel ?? (json.provider === 'zhipu' ? '智谱 GLM' : 'DeepSeek');
        setFallbackNotice(`${json.fallbackFrom.label} ${reason}，已自动改用 ${toLabel} 回复。`);
      } else {
        setFallbackNotice(null);
      }
      setMessages((prev) => [...prev, { role: 'assistant', content: json.content! }]);
    } catch (err) {
      setFallbackNotice(null);
      setError(err instanceof Error ? err.message : 'AI 调用失败');
      // 请求失败时保留用户发言，允许直接重试
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
            <Sparkles size={14} className="text-gold" />
            AI 牌局助教
          </div>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
            会附带当前牌局 PBN 与双明手结果一起提问；内容由模型生成，仅供参考。
          </p>
        </div>
        <SelectField
          value={provider}
          onChange={(e) => {
            const id = e.target.value === 'deepseek' ? 'deepseek' : 'zhipu';
            setProvider(id);
            setFallbackNotice(null);
            try {
              localStorage.setItem('bd-ai-provider', id);
            } catch {
              /* ignore */
            }
          }}
          wrapperClassName="inline-flex shrink-0 items-center"
          className="rounded-full border border-line bg-surface py-1 pl-3 pr-8 text-[12px] font-medium text-ink-2 focus:border-gold focus:outline-none"
          aria-label="切换 AI 模型"
          title="切换 AI 模型"
        >
          {(providers.length
            ? providers
            : [
                { id: 'zhipu' as const, label: '智谱 GLM', model: 'GLM-4-Flash', configured: true },
                { id: 'deepseek' as const, label: 'DeepSeek', model: 'deepseek-flash', configured: true },
              ]
          ).map((p) => (
            <option key={p.id} value={p.id}>
              {p.label} · {p.model}
            </option>
          ))}
        </SelectField>
      </div>

      {providerUnavailable && (
        <div className="flex items-start gap-2 rounded-xl border border-gold/40 bg-gold-soft/40 px-3 py-2 text-[12px] leading-relaxed text-ink-2">
          <TriangleAlert size={14} className="mt-0.5 shrink-0 text-gold" />
          服务端尚未配置 {activeProvider?.label}（{activeProvider?.model}）的 API Key，可在服务器 .env 中补充 ZHIPU_API_KEY / DEEPSEEK_API_KEY。
        </div>
      )}

      {fallbackNotice && (
        <div className="flex items-start gap-2 rounded-xl border border-gold/40 bg-gold-soft/40 px-3 py-2 text-[12px] leading-relaxed text-ink-2" data-ai-fallback-notice>
          <TriangleAlert size={14} className="mt-0.5 shrink-0 text-gold" />
          {fallbackNotice}
        </div>
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-bg/40 px-4 py-5">
            <div className="text-[12.5px] font-medium text-ink-2">可以从这些问题开始：</div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  disabled={busy}
                  onClick={() => void send(q.text)}
                  className="rounded-full border border-line bg-surface px-2.5 py-1 text-[12px] text-ink-2 transition-colors hover:border-gold/60 hover:text-ink disabled:opacity-50"
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={i} className={`flex gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {m.role === 'assistant' && (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
                  <Bot size={13} />
                </span>
              )}
              <div
                className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-[13px] leading-relaxed ${
                  m.role === 'user' ? 'rounded-tr-sm bg-primary text-primary-ink' : 'rounded-tl-sm border border-line bg-surface text-ink'
                }`}
              >
                {m.content}
              </div>
              {m.role === 'user' && (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted">
                  <UserRound size={13} />
                </span>
              )}
            </div>
          ))
        )}
        {busy && (
          <div className="flex items-center gap-2 text-[12.5px] text-muted">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Bot size={13} />
            </span>
            <LoaderCircle size={13} className="animate-spin-slow" />
            {activeProvider?.label ? `${activeProvider.label} · ${activeProvider.model}` : '模型'} 正在思考…
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft/60 px-3 py-2 text-[12px] leading-relaxed text-danger">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {messages.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q.label}
              type="button"
              disabled={busy}
              onClick={() => void send(q.text)}
              className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11.5px] text-muted transition-colors hover:border-gold/60 hover:text-ink disabled:opacity-50"
            >
              {q.label}
            </button>
          ))}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMessages([]);
              setError(null);
              setFallbackNotice(null);
            }}
            className="rounded-full px-2.5 py-1 text-[11.5px] text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            清空对话
          </button>
        </div>
      )}

      <form
        className="flex shrink-0 items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(input);
            }
          }}
          rows={2}
          maxLength={1000}
          placeholder="问点什么，例如：这手牌为什么首攻方块？"
          className="min-h-[44px] flex-1 resize-none rounded-xl border border-line bg-bg/60 px-3 py-2 text-[13px] leading-relaxed text-ink placeholder:text-muted/70 focus:border-gold focus:outline-none"
        />
        <button type="submit" disabled={busy || !input.trim()} className="btn btn-sm btn-primary h-[44px] shrink-0">
          {busy ? <LoaderCircle size={14} className="animate-spin-slow" /> : <Send size={14} />}
          发送
        </button>
      </form>
    </div>
  );
}
