import { createRegistry, type Constraint } from '@hayato/bridge-constraints';
import { FACT_KEYS, type CallFacts, type RuleAction } from '@hayato/bridge-system';
import type { Card, Suit } from '@hayato/bridge-core';
import { SelectField } from '@/components/select-field';

export const field = 'rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-sm min-w-0 max-w-full';
const row = 'flex flex-wrap items-center gap-2';
const box = 'space-y-2 border-l-2 border-line pl-3';
const suits = ['S', 'H', 'D', 'C'];
const strains = [...suits, 'NT'];
const targets = ['partner_suit', 'my_suit', 'agreed_suit'];
const evaluators = createRegistry().names();
const defaults: Record<Constraint['kind'], Constraint> = {
  hcp: { kind: 'hcp', min: 0 }, suitLength: { kind: 'suitLength', suit: 'S', min: 5 },
  shape: { kind: 'shape', pattern: 'balanced' }, holds: { kind: 'holds', cards: [] },
  eval: { kind: 'eval', name: 'controls', min: 1 }, ref: { kind: 'ref', name: '' },
  and: { kind: 'and', of: [{ kind: 'hcp', min: 0 }] }, or: { kind: 'or', of: [{ kind: 'hcp', min: 0 }] },
  not: { kind: 'not', of: { kind: 'true' } }, seat: { kind: 'seat', seat: 'partner', of: { kind: 'true' } },
  true: { kind: 'true' }, false: { kind: 'false' },
};
const labels: Record<Constraint['kind'], string> = {
  hcp: '大牌点', suitLength: '花色张数', shape: '牌型', holds: '持有牌', eval: '指标', ref: '命名约束',
  and: '全部满足', or: '任一满足', not: '不满足', seat: '指定座位', true: '不限', false: '不成立',
};

export function Choice<T extends string>({ value, values, set, label }: {
  value: T; values: readonly string[]; set: (v: T) => void; label: string;
}) {
  return <SelectField aria-label={label} className={field} value={value} onChange={e => set(e.target.value as T)}>
    {[...new Set([...values, value])].map(s => <option key={s} value={s}>{s || '无'}</option>)}
  </SelectField>;
}

function NumberBox({ label, value, set }: { label: string; value?: number; set: (v?: number) => void }) {
  return <input type="number" aria-label={label} placeholder={label} className={`${field} w-20`}
    value={value ?? ''} onChange={e => set(e.target.value === '' ? undefined : e.target.valueAsNumber)} />;
}

function Pairs({ value, set }: { value: Record<string, string | number | boolean>; set: (v: typeof value) => void }) {
  const entries = Object.entries(value);
  return <div className={box}>
    {entries.map(([key, val], i) => <div key={i} className={row}>
      <input className={field} aria-label="参数名" value={key} onChange={e => set(Object.fromEntries(entries.map(([k, v], j) => [i === j ? e.target.value : k, v])))} />
      <input className={field} aria-label="参数值" value={String(val)} onChange={e => {
        const text = e.target.value;
        set({ ...value, [key]: /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : /^(true|false)$/.test(text) ? text === 'true' : text });
      }} />
      <button onClick={() => set(Object.fromEntries(entries.filter((_, j) => i !== j)))}>移除参数</button>
    </div>)}
    <button className="text-primary" onClick={() => set({ ...value, '': '' })}>＋ 参数</button>
  </div>;
}

export function Condition({ value: c, set, remove }: { value: Constraint; set: (c: Constraint) => void; remove?: () => void }) {
  return <div className={box}>
    <div className={row}>
      <SelectField aria-label="条件类型" className={field} value={c.kind} onChange={e => set(defaults[e.target.value as Constraint['kind']])}>
        {Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </SelectField>
      {c.kind === 'suitLength' && <Choice label="花色" value={c.suit} values={suits} set={suit => set({ ...c, suit })} />}
      {c.kind === 'eval' && <Choice label="指标" value={c.name} values={evaluators} set={name => set({ ...c, name })} />}
      {(c.kind === 'hcp' || c.kind === 'suitLength' || c.kind === 'eval') && <>
        <NumberBox label="下限" value={c.min} set={min => set({ ...c, min })} /> 至
        <NumberBox label="上限" value={c.max} set={max => set({ ...c, max })} />
      </>}
      {c.kind === 'shape' && <input aria-label="牌型" className={field} value={c.pattern} onChange={e => set({ ...c, pattern: e.target.value })} />}
      {c.kind === 'ref' && <input aria-label="约束名" className={field} value={c.name} onChange={e => set({ ...c, name: e.target.value })} />}
      {c.kind === 'holds' && <>
        <input aria-label="牌张" className={field} placeholder="SA HK" value={c.cards.join(' ')}
          onChange={e => set({ ...c, cards: e.target.value.toUpperCase().split(/[\s,]+/) as Card[] })} />
        <label><input type="checkbox" checked={c.all !== false} onChange={e => set({ ...c, all: e.target.checked })} /> 全部持有</label>
      </>}
      {c.kind === 'seat' && <Choice label="座位" value={c.seat} values={['self', 'partner', 'lho', 'rho', 'N', 'E', 'S', 'W']} set={seat => set({ ...c, seat })} />}
      {remove && <button className="text-red-600" onClick={remove}>移除</button>}
    </div>
    {c.kind === 'eval' && <Pairs value={c.args ?? {}} set={args => set({ ...c, args: args as typeof c.args })} />}
    {(c.kind === 'seat' || c.kind === 'not') && <Condition value={c.of} set={of => set({ ...c, of })} />}
    {(c.kind === 'and' || c.kind === 'or') && <>
      {c.of.map((child, i) => <Condition key={i} value={child}
        set={v => set({ ...c, of: c.of.map((x, j) => i === j ? v : x) })}
        remove={() => set(c.of.length === 1 ? defaults.true : { ...c, of: c.of.filter((_, j) => i !== j) })} />)}
      <button className="text-primary" onClick={() => set({ ...c, of: [...c.of, defaults.hcp] })}>＋ 子条件</button>
    </>}
  </div>;
}

const flags = new Set(['passed_hand', 'partner_passed', 'partner_bid', 'opponent_bid', 'last_call_is_pass',
  'last_call_is_double', 'forcing_active', 'game_force_active', 'asking_pending', 'partner_opened', 'i_opened']);
function factDefault(k: string) {
  if (k === 'all' || k === 'any') return [{}];
  if (k === 'not' || k === 'config') return {};
  if (flags.has(k)) return true;
  if (k === 'my_calls' || k.endsWith('_level')) return 1;
  if (k === 'unbid_suits') return ['S'];
  if (k.endsWith('_suit')) return 'S';
  if (k.endsWith('_role')) return 'opener';
  if (k === 'phase') return 'opening';
  if (k === 'highest_bid_by' || k === 'opening_side') return 'ours';
  if (k === 'last_call_by') return 'partner';
  if (k.includes('convention')) return 'stayman';
  return '1C';
}

export function Facts({ value, set }: { value: CallFacts; set: (v: CallFacts) => void }) {
  return <div className={box}>
    {Object.entries(value).map(([k, v]) => {
      const update = (next: unknown) => set({ ...value, [k]: next });
      return <div key={k} className={row}>
        <code>{k}</code>
        {k === 'not' ? <Facts value={v} set={update} /> : k === 'config' ? <Pairs value={v} set={update} /> :
          k === 'all' || k === 'any' ? <div className="space-y-2">
            {(v as CallFacts[]).map((child, i, list) => <div key={i}>
              <Facts value={child} set={next => update(list.map((f, j) => j === i ? next : f))} />
              {list.length > 1 && <button onClick={() => update(list.filter((_, j) => i !== j))}>移除分组</button>}
            </div>)}
            <button onClick={() => update([...v, {}])}>＋ 分组</button>
          </div> : typeof v === 'boolean' ? <Choice label={k} values={['true', 'false']} value={String(v)} set={s => update(s === 'true')} /> :
            <input aria-label={k} className={field} type={typeof v === 'number' ? 'number' : 'text'} value={String(v)}
              onChange={e => {
                const s = e.target.value;
                update(typeof v === 'number' ? Number(s) : Array.isArray(v) || s.includes(',') ? s.split(',').map(x => x.trim()) : s);
              }} />}
        <button className="text-red-600" onClick={() => set(Object.fromEntries(Object.entries(value).filter(([key]) => key !== k)))}>移除事实</button>
      </div>;
    })}
    <SelectField className={field} aria-label="添加事实" value="" onChange={e => set({ ...value, [e.target.value]: factDefault(e.target.value) })}>
      <option value="" disabled>＋ 触发事实</option>
      {FACT_KEYS.filter(k => !(k in value)).map(k => <option key={k}>{k}</option>)}
    </SelectField>
  </div>;
}

export function ActionFields({ action: a, set }: { action: RuleAction; set: (a: RuleAction) => void }) {
  return <div className={row}>
    {a.kind === 'raise' && <Choice label="加叫对象" values={targets} value={a.target ?? 'partner_suit'} set={target => set({ ...a, target })} />}
    {a.kind === 'bid' && <Choice label="目标花色" values={[...strains, ...targets, 'unbid', 'cue']} value={a.suit} set={suit => set({ ...a, suit })} />}
    {(a.kind === 'raise' || a.kind === 'bid') && <NumberBox label="阶数" value={a.level} set={level => set({ ...a, level })} />}
    {a.kind === 'cheapest' && <>
      <NumberBox label="最低阶" value={a.minLevel} set={minLevel => set({ ...a, minLevel })} />
      {strains.map(s => {
        const strain = s as Suit | 'NT';
        const list = a.strains ?? strains as (Suit | 'NT')[];
        return <label key={s}><input type="checkbox" checked={list.includes(strain)}
          onChange={e => set({ ...a, strains: e.target.checked ? [...list, strain] : list.filter(v => v !== strain) })} /> {s}</label>;
      })}
    </>}
  </div>;
}
