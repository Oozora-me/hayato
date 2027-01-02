'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { SEATS, SUITS, type Seat, type Suit } from '@hayato/bridge-core';
import { SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { SelectField } from '@/components/select-field';
import {
  buildDealConditions,
  emptySeatCondition,
  EVALUATOR_OPTIONS,
  SUIT_EVALUATORS,
  REQUIRED_SUIT_EVALUATORS,
  PRESET_CATEGORIES,
  filterPresets,
  SEAT_CN,
  type DealConditionsState,
  type EvaluatorKey,
  type PresetKey,
  type PresetValue,
  type SeatConditionState,
} from './deal-condition-model';

const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const INPUT_CLS = 'w-full rounded-md border border-line bg-surface-2 px-2 py-1 text-sm';
const NUM_CLS = 'w-full rounded-md border border-line bg-surface-2 px-1.5 py-1 text-center text-sm';

interface Props {
  value: DealConditionsState;
  preset: PresetKey;
  onChange: (next: DealConditionsState) => void;
  onPresetChange: (preset: PresetValue) => void;
  /** 嵌入其它卡片时去掉外层边框/留白，节省垂直高度 */
  embedded?: boolean;
  extraDrawer?: ReactNode;
  extraConfigured?: boolean;
}

export default function DealConditionEditor({ value, preset, onChange, onPresetChange, embedded = false, extraDrawer, extraConfigured = false }: Props) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<string>(() => {
    const found = PRESET_CATEGORIES.find((c) => c.presets.some((p) => p.value === preset));
    return found?.id ?? 'all';
  });
  const built = useMemo(() => buildDealConditions(value), [value]);
  const configured = extraConfigured || built.summary.length > 0 || Boolean(value.predeal.trim()) || Boolean(value.maxAttempts.trim());
  const selectedPreset = PRESET_CATEGORIES.flatMap((c) => c.presets).find((p) => p.value === preset);
  const visiblePresets = useMemo(() => filterPresets(query, categoryId === 'all' ? 'all' : categoryId), [query, categoryId]);

  function updateSeat(seat: Seat, patch: Partial<SeatConditionState>) {
    onChange({ ...value, seats: { ...value.seats, [seat]: { ...value.seats[seat], ...patch } } });
  }

  function updateSuit(seat: Seat, suit: Suit, key: 'min' | 'max', raw: string) {
    const current = value.seats[seat];
    updateSeat(seat, { suits: { ...current.suits, [suit]: { ...current.suits[suit], [key]: raw } } });
  }

  function clearAll() {
    onChange({
      seats: { N: emptySeatCondition(), E: emptySeatCondition(), S: emptySeatCondition(), W: emptySeatCondition() },
      predeal: '',
      maxAttempts: '',
    });
    onPresetChange('random');
  }

  return (
    <section className={embedded ? '' : 'rounded-2xl border border-line bg-surface p-4'}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="eyebrow flex shrink-0 items-center gap-1"><Sparkles size={12} /> 发牌条件</span>
        <input
          data-testid="preset-search"
          className="min-h-10 min-w-[160px] flex-1 rounded-md border border-line bg-surface-2 px-2 py-1 text-xs"
          placeholder="搜索快捷牌型，如 1NT、弱二、QP"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="button"
          data-testid="preset-random"
          onClick={() => onPresetChange('random')}
          className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
            preset === 'random'
              ? 'border-primary/50 bg-primary/10 font-medium text-primary'
              : 'border-line bg-surface-2 text-ink-2 hover:border-primary/30'
          }`}
        >
          随机牌
        </button>
        <button
          type="button"
          data-testid="practice-advanced-toggle"
          className="btn btn-surface btn-sm min-h-10 !px-3 text-xs"
          onClick={() => setAdvancedOpen(true)}
          aria-expanded={advancedOpen}
        >
          <SlidersHorizontal size={14} />
          更多条件
          {configured && <span data-testid="practice-setup-configured" className="ml-0.5 inline-flex h-2 w-2 rounded-full bg-primary" title="已配置额外条件" />}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1" role="tablist" aria-label="发牌条件类别">
        <button type="button" data-testid="preset-category-all" onClick={() => setCategoryId('all')} className={`rounded-full border px-2 py-0.5 text-[11px] ${categoryId === 'all' ? 'border-primary bg-primary text-primary-ink' : 'border-line bg-surface-2 text-ink-2'}`}>全部</button>
        {PRESET_CATEGORIES.map((cat) => (
          <button key={cat.id} type="button" data-testid={`preset-category-${cat.id}`} onClick={() => setCategoryId(cat.id)} className={`rounded-full border px-2 py-0.5 text-[11px] ${categoryId === cat.id ? 'border-primary bg-primary text-primary-ink' : 'border-line bg-surface-2 text-ink-2'}`}>{cat.label}</button>
        ))}
      </div>
      <div className="mt-2 grid max-h-32 grid-cols-2 gap-1 overflow-y-auto lg:grid-cols-3" data-testid="preset-grid">
        {visiblePresets.map((p) => (
          <button
            key={p.value}
            type="button"
            data-testid={`preset-${p.value}`}
            onClick={() => onPresetChange(p.value)}
            className={`min-h-10 rounded-lg border px-2 py-1.5 text-left text-[11px] ${preset === p.value ? 'border-primary bg-primary/10 text-primary' : 'border-line bg-surface-2 text-ink-2 hover:border-primary/30'}`}
          >
            <span className="block truncate font-medium">{p.label}</span>
            <span className="block truncate text-[10px] opacity-80">{p.hint}</span>
          </button>
        ))}
        {visiblePresets.length === 0 && <div className="col-span-full px-1 py-2 text-[11px] text-ink-3">没有匹配的快捷牌型，可以直接在四家条件里填写。</div>}
      </div>
      <select
        data-testid="preset-category"
        className="sr-only"
        aria-label="发牌条件类别"
        value={categoryId === 'all' ? PRESET_CATEGORIES[0]!.id : categoryId}
        onChange={(e) => setCategoryId(e.target.value)}
      >
        {PRESET_CATEGORIES.map((cat) => <option key={cat.id} value={cat.id}>{cat.label}</option>)}
      </select>
      <select
        data-testid="preset-select"
        className="sr-only"
        aria-label="发牌快捷条件"
        value={preset === 'custom' ? 'custom' : preset}
        onChange={(e) => {
          if (e.target.value === 'custom' || e.target.value === 'random') {
            if (e.target.value === 'random') onPresetChange('random');
            return;
          }
          onPresetChange(e.target.value as PresetValue);
        }}
      >
        <option value="random">随机牌</option>
        {preset === 'custom' && <option value="custom">自定义（来自「{selectedPreset?.label ?? '随机牌'}」）</option>}
        {PRESET_CATEGORIES.flatMap((c) => c.presets).map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-line bg-surface-2/60 px-2 py-1">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-[11px]" data-testid="condition-summary">
          <span className="shrink-0 font-medium text-ink-2">当前条件</span>
          {built.errors.length > 0 ? (
            <span className="text-red-600">有 {built.errors.length} 项条件错误</span>
          ) : built.summary.length === 0 ? (
            <span className="rounded border border-line bg-surface px-1.5 py-0.5 text-ink-2">随机牌（四家随机均分 52 张）</span>
          ) : (
            built.summary.map((line) => (
              <span key={line} className="rounded border border-line bg-surface px-1.5 py-0.5 text-ink-2">{line}</span>
            ))
          )}
        </div>
        {(built.summary.length > 0 || built.errors.length > 0) && (
          <button type="button" className="btn btn-ghost btn-sm !px-1.5 !py-0.5 text-[11px]" onClick={clearAll}>清空</button>
        )}
        {built.errors.length > 0 && (
          <ul className="w-full space-y-0.5 border-t border-line/70 pt-1 text-[11px] text-red-600">
            {built.errors.map((err, i) => <li key={i}>• {err}</li>)}
          </ul>
        )}
      </div>

      {advancedOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35" data-testid="practice-setup-drawer-overlay" onClick={() => setAdvancedOpen(false)}>
          <aside
            className="flex h-full w-full max-w-3xl flex-col border-l border-line bg-surface shadow-2xl"
            data-testid="practice-setup-drawer"
            role="dialog"
            aria-label="更多发牌条件"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <div className="eyebrow">更多条件</div>
                <div className="text-xs text-ink-3">四家手牌限制、预置牌、脚本和双明手都在这里改。</div>
              </div>
              <button type="button" data-testid="practice-setup-drawer-close" className="btn-icon-bordered h-9 w-9" onClick={() => setAdvancedOpen(false)} aria-label="关闭更多条件">
                <X size={15} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div data-testid="practice-advanced-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-ink-2">
              每家可设置 HCP、四门花色长度、牌型、必含牌与其他指标；同一家内条件为「且」，不填即不限制。
            </div>
            <span className="text-[11px] text-ink-3">修改任一条件会自动切到「自定义」</span>
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-2 xl:grid-cols-4">
            {SEATS.map((seat) => {
              const s = value.seats[seat];
              return (
                <div key={seat} className="rounded-xl border border-line bg-surface-2/60 p-3" data-testid={`seat-conditions-${seat}`}>
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-medium">{seat}（{SEAT_CN[seat]}）</div>
                    <span className="text-[11px] text-ink-3">留空 = 任意</span>
                  </div>

                  <div className="mt-2">
                    <div className="text-xs text-ink-2">HCP 大牌点</div>
                    <div className="mt-1 flex items-center gap-1">
                      <input
                        aria-label={`${SEAT_CN[seat]}家 HCP 下限`}
                        data-testid={`hcp-min-${seat}`}
                        className={NUM_CLS}
                        inputMode="numeric"
                        placeholder="0"
                        value={s.hcpMin}
                        onChange={(e) => updateSeat(seat, { hcpMin: e.target.value })}
                      />
                      <span className="text-xs text-ink-3">–</span>
                      <input
                        aria-label={`${SEAT_CN[seat]}家 HCP 上限`}
                        data-testid={`hcp-max-${seat}`}
                        className={NUM_CLS}
                        inputMode="numeric"
                        placeholder="37"
                        value={s.hcpMax}
                        onChange={(e) => updateSeat(seat, { hcpMax: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="mt-2">
                    <div className="text-xs text-ink-2">花色张数</div>
                    <div className="mt-1 space-y-1">
                      {SUITS.map((suit) => (
                        <div key={suit} className="flex items-center gap-1">
                          <span className={`w-4 text-center text-sm ${suit === 'H' || suit === 'D' ? 'text-red-600' : 'text-ink'}`}>
                            {SUIT_SYMBOL[suit]}
                          </span>
                          <input
                            aria-label={`${SEAT_CN[seat]}家${SUIT_SYMBOL[suit]}下限`}
                            data-testid={`len-${suit}-min-${seat}`}
                            className={NUM_CLS}
                            inputMode="numeric"
                            placeholder="0"
                            value={s.suits[suit].min}
                            onChange={(e) => updateSuit(seat, suit, 'min', e.target.value)}
                          />
                          <span className="text-xs text-ink-3">–</span>
                          <input
                            aria-label={`${SEAT_CN[seat]}家${SUIT_SYMBOL[suit]}上限`}
                            data-testid={`len-${suit}-max-${seat}`}
                            className={NUM_CLS}
                            inputMode="numeric"
                            placeholder="13"
                            value={s.suits[suit].max}
                            onChange={(e) => updateSuit(seat, suit, 'max', e.target.value)}
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="mt-2">
                    <label className="text-xs text-ink-2" htmlFor={`shape-${seat}`}>牌型模式</label>
                    <input
                      id={`shape-${seat}`}
                      data-testid={`shape-${seat}`}
                      className={`mt-1 ${INPUT_CLS}`}
                      placeholder="如 4333、balanced、semibalanced、(54)xx-(54)(40)"
                      value={s.shape}
                      onChange={(e) => updateSeat(seat, { shape: e.target.value })}
                    />
                    <div className="mt-0.5 text-[11px] text-ink-3">S-H-D-C 顺序，x 为任意；可用 balanced / semibalanced / + / -；T/J/Q/K 表示 10-13 张；多个牌型用 | 分隔</div>
                  </div>

                  <div className="mt-2">
                    <label className="text-xs text-ink-2" htmlFor={`holds-${seat}`}>必含牌</label>
                    <div className="mt-1 flex gap-1">
                      <input
                        id={`holds-${seat}`}
                        data-testid={`holds-${seat}`}
                        className={INPUT_CLS}
                        placeholder="如 SA HK ST"
                        value={s.holds}
                        onChange={(e) => updateSeat(seat, { holds: e.target.value })}
                      />
                      <SelectField
                        wrapperClassName="relative shrink-0"
                        aria-label={`${SEAT_CN[seat]}家必含牌方式`}
                        data-testid={`holds-mode-${seat}`}
                        className="rounded-md border border-line bg-surface-2 py-1 pl-1.5 pr-6 text-xs"
                        value={s.holdsAll ? 'all' : 'any'}
                        onChange={(e) => updateSeat(seat, { holdsAll: e.target.value === 'all' })}
                      >
                        <option value="all">全部</option>
                        <option value="any">任一</option>
                      </SelectField>
                    </div>
                  </div>

                  <div className="mt-2">
                    <label className="text-xs text-ink-2" htmlFor={`eval-${seat}`}>其他指标</label>
                    <SelectField
                      wrapperClassName="mt-1 block"
                      id={`eval-${seat}`}
                      data-testid={`eval-${seat}`}
                      className="w-full rounded-md border border-line bg-surface-2 py-1 pl-2 pr-7 text-sm"
                      value={s.evalName}
                      onChange={(e) => updateSeat(seat, { evalName: e.target.value as EvaluatorKey | '' })}
                    >
                      {EVALUATOR_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </SelectField>
                    {s.evalName && SUIT_EVALUATORS.has(s.evalName) && (
                      <SelectField
                        wrapperClassName="mt-1 block"
                        aria-label={`${SEAT_CN[seat]}家指标花色`}
                        data-testid={`eval-suit-${seat}`}
                        className="w-full rounded-md border border-line bg-surface-2 py-1 pl-2 pr-7 text-sm"
                        value={s.evalSuit || (REQUIRED_SUIT_EVALUATORS.has(s.evalName) ? 'S' : '')}
                        onChange={(e) => updateSeat(seat, { evalSuit: e.target.value as Suit | '' })}
                      >
                        {!REQUIRED_SUIT_EVALUATORS.has(s.evalName) && <option value="">整手</option>}
                        {SUITS.map((suit) => <option key={suit} value={suit}>{SUIT_SYMBOL[suit]}</option>)}
                      </SelectField>
                    )}
                    {s.evalName && (
                      <div className="mt-1 flex items-center gap-1">
                        <input
                          aria-label={`${SEAT_CN[seat]}家指标下限`}
                          data-testid={`eval-min-${seat}`}
                          className={NUM_CLS}
                          inputMode="numeric"
                          placeholder="下限"
                          value={s.evalMin}
                          onChange={(e) => updateSeat(seat, { evalMin: e.target.value })}
                        />
                        <span className="text-xs text-ink-3">–</span>
                        <input
                          aria-label={`${SEAT_CN[seat]}家指标上限`}
                          data-testid={`eval-max-${seat}`}
                          className={NUM_CLS}
                          inputMode="numeric"
                          placeholder="上限"
                          value={s.evalMax}
                          onChange={(e) => updateSeat(seat, { evalMax: e.target.value })}
                        />
                      </div>
                    )}
                    <SelectField
                      wrapperClassName="mt-1 block"
                      aria-label={`${SEAT_CN[seat]}家第二指标`}
                      data-testid={`eval2-${seat}`}
                      className="w-full rounded-md border border-line bg-surface-2 py-1 pl-2 pr-7 text-sm"
                      value={s.eval2Name}
                      onChange={(e) => updateSeat(seat, { eval2Name: e.target.value as EvaluatorKey | '' })}
                    >
                      {EVALUATOR_OPTIONS.map((o) => (
                        <option key={`2-${o.value}`} value={o.value}>{o.value ? `第二指标：${o.label}` : '第二指标：不限制'}</option>
                      ))}
                    </SelectField>
                    {s.eval2Name && SUIT_EVALUATORS.has(s.eval2Name) && (
                      <SelectField
                        wrapperClassName="mt-1 block"
                        aria-label={`${SEAT_CN[seat]}家第二指标花色`}
                        data-testid={`eval2-suit-${seat}`}
                        className="w-full rounded-md border border-line bg-surface-2 py-1 pl-2 pr-7 text-sm"
                        value={s.eval2Suit || (REQUIRED_SUIT_EVALUATORS.has(s.eval2Name) ? 'S' : '')}
                        onChange={(e) => updateSeat(seat, { eval2Suit: e.target.value as Suit | '' })}
                      >
                        {!REQUIRED_SUIT_EVALUATORS.has(s.eval2Name) && <option value="">整手</option>}
                        {SUITS.map((suit) => <option key={suit} value={suit}>{SUIT_SYMBOL[suit]}</option>)}
                      </SelectField>
                    )}
                    {s.eval2Name && (
                      <div className="mt-1 flex items-center gap-1">
                        <input
                          aria-label={`${SEAT_CN[seat]}家第二指标下限`}
                          data-testid={`eval2-min-${seat}`}
                          className={NUM_CLS}
                          inputMode="numeric"
                          placeholder="下限"
                          value={s.eval2Min}
                          onChange={(e) => updateSeat(seat, { eval2Min: e.target.value })}
                        />
                        <span className="text-xs text-ink-3">–</span>
                        <input
                          aria-label={`${SEAT_CN[seat]}家第二指标上限`}
                          data-testid={`eval2-max-${seat}`}
                          className={NUM_CLS}
                          inputMode="numeric"
                          placeholder="上限"
                          value={s.eval2Max}
                          onChange={(e) => updateSeat(seat, { eval2Max: e.target.value })}
                        />
                      </div>
                    )}
                    <input
                      aria-label={`${SEAT_CN[seat]}家自定义权重`}
                      data-testid={`custom-weights-${seat}`}
                      className={`mt-1 ${INPUT_CLS}`}
                      placeholder="自定义权重，如 4,3,2,1"
                      value={s.customWeights}
                      onChange={(e) => updateSeat(seat, { customWeights: e.target.value })}
                    />
                    <div className="mt-1 flex items-center gap-1">
                      <input
                        aria-label={`${SEAT_CN[seat]}家自定义权重下限`}
                        data-testid={`custom-min-${seat}`}
                        className={NUM_CLS}
                        inputMode="numeric"
                        placeholder="权重下限"
                        value={s.customMin}
                        onChange={(e) => updateSeat(seat, { customMin: e.target.value })}
                      />
                      <span className="text-xs text-ink-3">–</span>
                      <input
                        aria-label={`${SEAT_CN[seat]}家自定义权重上限`}
                        data-testid={`custom-max-${seat}`}
                        className={NUM_CLS}
                        inputMode="numeric"
                        placeholder="上限"
                        value={s.customMax}
                        onChange={(e) => updateSeat(seat, { customMax: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <label className="text-sm">
              <span className="text-xs text-ink-2">预置牌（每行一个座位：N: SA SK SQ，用于固定发牌）</span>
              <textarea
                data-testid="practice-predeal"
                className={`mt-1 min-h-[4.5rem] ${INPUT_CLS}`}
                placeholder={'N: SA SK SQ\nE: HA'}
                value={value.predeal}
                onChange={(e) => onChange({ ...value, predeal: e.target.value })}
              />
            </label>
            <label className="text-sm">
              <span className="text-xs text-ink-2">最大尝试次数（留空默认 200000）</span>
              <input
                data-testid="practice-max-attempts"
                className={`mt-1 ${INPUT_CLS}`}
                inputMode="numeric"
                placeholder="200000"
                value={value.maxAttempts}
                onChange={(e) => onChange({ ...value, maxAttempts: e.target.value })}
              />
              <div className="mt-1 text-[11px] text-ink-3">条件过紧时拒绝采样可能失败，可适当调大或放宽条件。</div>
            </label>
          </div>

          {extraDrawer}
          <div className="mt-4 flex justify-end">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setAdvancedOpen(false)}>完成</button>
          </div>
        </div>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
