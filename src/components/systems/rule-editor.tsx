import { useEffect, useMemo, useRef, useState } from 'react';
import { describe, type Constraint } from '@hayato/bridge-constraints';
import { validateSystem, type RuleAction, type SysRule, type SysState, type SystemDoc } from '@hayato/bridge-system';
import { changeRule, trial } from './rule-model';
import { ActionFields, Choice, Condition, Facts, field } from './rule-fields';

const calls = ['P', 'X', 'XX', ...Array.from({ length: 7 }, (_, i) => ['C', 'D', 'H', 'S', 'NT'].map(s => `${i + 1}${s}`)).flat()];
const actions: Record<string, RuleAction> = { raise: { kind: 'raise' }, bid: { kind: 'bid', suit: 'unbid' }, cheapest: { kind: 'cheapest' }, cue: { kind: 'cue' } };
const section = 'rounded-2xl border border-line bg-surface p-4 space-y-3';
const sample = 'AQJ52.KJ4.QT9.K7';

export default function RuleEditor({ doc, state, original, close, save }: {
  doc: SystemDoc; state: SysState; original: SysRule | null; close: () => void; save: (doc: SystemDoc) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const [draft, setDraft] = useState<SysRule>(original ?? { id: '', priority: 100, call: 'P' });
  const [hand, setHand] = useState(sample);
  const [history, setHistory] = useState(() => {
    const prefix = state.pattern.replace(/-?\s*\?$/, '').trim();
    return /[.*()|]/.test(prefix) ? '' : prefix;
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const update = (patch: Partial<SysRule>) => { setDraft({ ...draft, ...patch }); setError(''); };
  const next = useMemo(() => changeRule(doc, state, original, draft), [doc, state, original, draft]);
  const report = useMemo(() => validateSystem(next), [next]);
  const invalid = !report.ok || !draft.id.trim() || !Number.isInteger(draft.priority ?? 0)
    || (draft.alert?.required && !draft.alert.text?.trim());
  const result = useMemo(() => {
    if (invalid) return { message: '修正校验错误后可试叫' };
    try { return { decision: trial(next, hand, history) }; }
    catch (e) { return { message: e instanceof Error ? e.message : String(e) }; }
  }, [invalid, next, hand, history]);
  const d = result.decision;
  const denies = draft.denies ?? [];
  const addDeny = (constraint?: Constraint, strength: 'strong' | 'soft' = 'strong') =>
    update({ denies: [...denies, { constraint, strength }] });
  async function submit(remove = false) {
    if (busy || (!remove && invalid)) return;
    if (remove && !window.confirm(`删除规则 ${original?.id} 并保存新版本？`)) return;
    setBusy(true);
    try {
      const definition = remove ? changeRule(doc, state, original, null) : next;
      const check = validateSystem(definition);
      if (!check.ok) throw new Error(check.errors[0]?.message);
      await save(definition);
      close();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return <dialog ref={dialog} data-testid="rule-editor" aria-label="规则编辑器"
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}
    className="m-auto max-h-[94dvh] w-[min(96vw,72rem)] rounded-3xl border border-line bg-surface text-sm text-ink shadow-[var(--shadow-float)] backdrop:bg-black/45">
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-surface px-5 py-4">
      <div className="mr-auto"><h2 className="text-base font-semibold">{original ? '编辑规则' : '新增规则'}</h2>
        <span className="text-xs text-ink-2">{state.pattern} · {state.id} · 保存后新开的练习生效</span></div>
      <button className="btn btn-surface btn-sm" disabled={busy} onClick={close}>取消</button>
      <button className="btn btn-primary btn-sm" data-testid="save-rule" disabled={busy || invalid} onClick={() => submit()}>校验并保存</button>
      {(invalid || error) && <p role="alert" className="w-full text-red-600">{error || report.errors.slice(0, 3).map(x => `${x.path}：${x.message}`).join('；') || '请检查规则 ID、优先级与 Alert 文本'}</p>}
    </div>
    <fieldset disabled={busy} className="grid min-w-0 gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-3">
        <div className={section}>
          <div className="flex flex-wrap gap-3">
            <label>规则 ID <input className={field} disabled={!!original} value={draft.id} onChange={e => update({ id: e.target.value.trim() })} /></label>
            <label>优先级 <input className={`${field} w-20`} type="number" value={draft.priority ?? 0} onChange={e => update({ priority: Number(e.target.value) })} /></label>
            <label>叫品 / 动作 <Choice label="叫品或动作" value={draft.call ?? draft.action?.kind ?? ''} values={[...calls, ...Object.keys(actions)]}
              set={v => update(actions[v] ? { action: actions[v], call: undefined } : { call: v as SysRule['call'], action: undefined })} /></label>
            {draft.action && <ActionFields action={draft.action} set={action => update({ action })} />}
            <label>约定叫 <Choice label="约定叫" values={['', ...Object.keys(doc.conventions)]} value={draft.convention ?? ''} set={v => update({ convention: v || undefined })} /></label>
            <label>逼叫 <Choice label="逼叫" values={['', 'none', 'one_round', 'game']} value={draft.establishes?.forcing ?? ''}
              set={v => update({ establishes: { ...draft.establishes, forcing: v || undefined, gameForce: v === 'game' } })} /></label>
          </div>
          <label className="block">规则说明<input className={`${field} w-full`} value={draft.explain ?? ''} onChange={e => update({ explain: e.target.value })} /></label>
          <label><input type="checkbox" checked={!!draft.alert?.required} onChange={e => update({ alert: { ...draft.alert, required: e.target.checked } })} /> 需要 Alert</label>
          {draft.alert?.required && <input className={`${field} w-full`} aria-label="Alert 文本" value={draft.alert.text ?? ''} onChange={e => update({ alert: { required: true, text: e.target.value } })} />}
        </div>
        <div className={section}><h3 className="text-sm font-medium">什么时候用这条规则</h3>
          <p className="text-xs text-ink-2">这些是叫牌进程里的事实，例如同伴是否开叫、当前是否逼叫。</p>
          <Facts value={draft.when ?? {}} set={when => update({ when: Object.keys(when).length ? when : undefined })} />
        </div>
        {(['requires', 'shows'] as const).map(key => <div key={key} data-testid={key} className={section}>
          <h3 className="text-sm font-medium">{key === 'requires' ? '手牌要求：引擎按这个选叫' : '公开含义：同伴按这个推断'}</h3>
          {draft[key] ? <Condition value={draft[key]} set={c => update({ [key]: c })} remove={() => update({ [key]: undefined })} />
            : <button className="text-primary" onClick={() => update({ [key]: { kind: 'and', of: [{ kind: 'hcp', min: 0 }] } })}>＋ 添加条件</button>}
          {key === 'shows' && draft.requires && <button className="text-primary" onClick={() => update({ shows: draft.requires })}>从手牌要求复制一次</button>}
        </div>)}
        <div className={section}>
          <h3 className="text-sm font-medium">明确排除的手牌</h3>
          {denies.map((item, i) => {
            const patch = (p: Partial<typeof item>) => update({ denies: denies.map((v, j) => i === j ? { ...v, ...p } : v) });
            return <div className="space-y-2" key={i}>
              <input className={field} aria-label="否认说明" value={item.text ?? ''} onChange={e => patch({ text: e.target.value })} />
              <Choice label="否认强度" values={['strong', 'soft']} value={item.strength ?? 'strong'} set={strength => patch({ strength })} />
              <button className="text-red-600" onClick={() => update({ denies: denies.filter((_, j) => i !== j) })}>移除否认</button>
              <Condition value={item.constraint ?? { kind: 'true' }} set={constraint => patch({ constraint })} />
            </div>;
          })}
          <button className="text-primary" onClick={() => addDeny({ kind: 'hcp', min: 18 })}>＋ 新增否认</button>
          <label className="block">本规则被跳过时派生否认 <Choice label="派生否认" values={['strong', 'soft', 'off']} value={draft.derivedDenies ?? 'strong'} set={derivedDenies => update({ derivedDenies })} /></label>
        </div>
        {original && <button className="btn btn-sm text-red-600" onClick={() => submit(true)}>删除本条规则</button>}
      </div>
      <aside className="space-y-3 self-start lg:sticky lg:top-24 lg:max-h-[72dvh] lg:overflow-auto">
        <div className={section}>
          <h3 className="font-medium">草稿试叫 · 北发牌，双无</h3>
          <label className="block">试叫手牌<input className={`${field} w-full`} value={hand} onChange={e => setHand(e.target.value)} /></label>
          <label className="block">叫牌序列<input className={`${field} w-full`} placeholder="开叫留空，例 1D P" value={history} onChange={e => setHistory(e.target.value)} /></label>
          <div className="space-y-2 break-words text-xs" data-testid="trial-result">
            {d ? <>
              <p className="text-base font-semibold text-primary">{d.seat} → {d.call} · {d.ruleId ?? d.mode}</p>
              <p>{d.explain}</p>
              <p>{d.ruleId === draft.id ? '命中当前规则' : d.candidates.find(c => c.ruleId === draft.id)?.exclusion?.reason ?? '未选中当前规则，请核对情境和条件'}</p>
              <details><summary>候选与排除</summary>{d.candidates.map((c, i) => <p key={i}>{c.ruleId} · {c.exclusion?.reason ?? c.status}</p>)}</details>
              {d.inference.added.filter(a => !a.strength).map((a, i) => <p key={i}>显示：{describe(a.constraint)}</p>)}
              {d.inference.derivedDenies.map(entry => <div key={entry.fromRule}>
                <p>派生 · {entry.fromRule}：{describe(entry.constraint)}</p>
                {entry.showRule === draft.id && <button className="text-primary"
                  disabled={denies.some(v => JSON.stringify(v.constraint) === JSON.stringify(entry.constraint))}
                  onClick={() => addDeny(entry.constraint, entry.strength)}>转为显式否认</button>}
              </div>)}
            </> : result.message}
          </div>
        </div>
        {report.warnings.filter(w => w.stateId === state.id).map((w, i) => <p className="text-xs text-amber-700" key={i}>{w.message}</p>)}
      </aside>
    </fieldset>
  </dialog>;
}
