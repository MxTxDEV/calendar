import { useMemo, useState } from 'react';
import { Copy, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { ANIMS, ICONS, ICON_BY_KEY, NODE_COLORS, suggestionsFor, type FlowEdge, type FlowNode, type Repeat, type Step } from '../lib/flow';
import { REPEAT_LABEL, WEEKDAY_SHORT, taskEnabled } from '../lib/flowPlan';

/** Campo de texto que só grava ao sair (evita um "desfazer" por letra digitada). */
function Commit({ value, onCommit, multiline, ...rest }: { value: string; onCommit: (v: string) => void; multiline?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const common = {
    defaultValue: value,
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { if (e.currentTarget.value !== value) onCommit(e.currentTarget.value); },
  };
  return multiline
    ? <textarea className="input" rows={4} {...common} placeholder={rest.placeholder} maxLength={Number(rest.maxLength) || 3000} />
    : <input className="input" {...rest} {...common} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); e.stopPropagation(); }} />;
}

const Chips = <T extends string | number>({ value, options, onPick }: { value: T; options: { v: T; l: string }[]; onPick: (v: T) => void }) => (
  <div className="fi-chips">{options.map((o) => <button key={String(o.v)} type="button" className={`fi-chip ${value === o.v ? 'on' : ''}`} aria-pressed={value === o.v} onClick={() => onPick(o.v)}>{o.l}</button>)}</div>
);

export function FlowInspector({
  node, edge, fxEdges, onNode, onStep, onEdge, onDelete, onDuplicate, onAddNext, onClose,
}: {
  node?: FlowNode; edge?: FlowEdge; fxEdges: boolean;
  onNode: (patch: Partial<FlowNode>) => void; onStep: (patch: Partial<Step>) => void; onEdge: (patch: Partial<FlowEdge>) => void;
  onDelete: () => void; onDuplicate: () => void; onAddNext: (type: string, label: string) => void; onClose: () => void;
}) {
  const [iconQ, setIconQ] = useState('');
  const [showIcons, setShowIcons] = useState(false);
  const found = useMemo(() => {
    const q = iconQ.trim().toLowerCase();
    return ICONS.filter((i) => !q || i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
  }, [iconQ]);

  if (edge) {
    const on = edge.animated ?? fxEdges;
    return (
      <aside className="flow-inspector" aria-label="Seta">
        <div className="fi-head"><b>Seta</b><button className="icon-btn" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>
        <div className="fi-body" key={edge.id}>
          <label className="fi-lbl">Texto da seta</label>
          <Commit value={edge.label} onCommit={(v) => onEdge({ label: v })} maxLength={40} placeholder="Ex.: sim, não, depois" />
          <label className="fi-lbl">Cor</label>
          <div className="fi-swatches">
            <button className="fn-swatch" style={{ background: '#8e8e93' }} aria-label="Cinza" onClick={() => onEdge({ color: null })} />
            {NODE_COLORS.map((c) => <button key={c} className="fn-swatch" style={{ background: c }} aria-label={`Cor ${c}`} onClick={() => onEdge({ color: c })} />)}
          </div>
          <label className="fi-lbl">Movimento</label>
          <Chips value={on ? 'on' : 'off'} options={[{ v: 'on', l: 'Com fluxo andando' }, { v: 'off', l: 'Parada' }]} onPick={(v) => onEdge({ animated: v === 'on' })} />
          <button className="btn danger sm" style={{ marginTop: 14 }} onClick={onDelete}><Trash2 size={16} /> Apagar seta</button>
        </div>
      </aside>
    );
  }
  if (!node) return null;

  const def = ICON_BY_KEY.get(node.type);
  const s = node.step ?? {};
  const asTask = taskEnabled(node);
  const repeat: Repeat = s.repeat ?? 'none';
  const sugs = suggestionsFor(node.type);
  const dayPicked = (d: number) => (s.weekdays ?? []).includes(d);

  return (
    <aside className="flow-inspector" aria-label="Editar bloco">
      <div className="fi-head"><b>Editar bloco</b><button className="icon-btn" onClick={onClose} aria-label="Fechar"><X size={18} /></button></div>
      <div className="fi-body" key={node.id}>
        <label className="fi-lbl">Nome</label>
        <Commit value={node.label} onCommit={(v) => onNode({ label: v })} maxLength={80} />

        <div className="fi-row">
          <button className="btn sm" onClick={() => setShowIcons((v) => !v)} aria-expanded={showIcons}>{def && <def.icon size={16} />} Trocar ícone</button>
          <button className="btn sm" onClick={onDuplicate}><Copy size={16} /> Duplicar</button>
          <button className="btn sm danger" onClick={onDelete} aria-label="Apagar bloco"><Trash2 size={16} /></button>
        </div>
        {showIcons && (
          <div className="fi-icons">
            <div className="fi-search"><Search size={14} /><input placeholder="Buscar ícone" value={iconQ} onChange={(e) => setIconQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /></div>
            <div className="fi-icon-grid">
              {found.map((i) => (
                <button key={i.key} className={`fi-ic ${i.key === node.type ? 'on' : ''}`} title={i.label} aria-label={i.label}
                  onClick={() => onNode({ type: i.key, label: !node.label || node.label === def?.label ? i.label : node.label })}>
                  <span style={{ background: i.color }}><i.icon size={16} color="#fff" /></span>
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="fi-lbl">Cor</label>
        <div className="fi-swatches">
          <button className="fn-swatch" style={{ background: def?.color ?? '#8e8e93' }} aria-label="Cor original" title="Cor original" onClick={() => onNode({ color: null })} />
          {NODE_COLORS.map((c) => <button key={c} className="fn-swatch" style={{ background: c }} aria-label={`Cor ${c}`} onClick={() => onNode({ color: c })} />)}
          <input type="color" className="fi-color" aria-label="Escolher outra cor" value={node.color && /^#[0-9a-f]{6}$/i.test(node.color) ? node.color : '#007aff'} onChange={(e) => onNode({ color: e.target.value })} />
        </div>

        <label className="fi-lbl">Movimento</label>
        <Chips value={node.anim ?? 'none'} options={ANIMS.map((a) => ({ v: a.key, l: a.label }))} onPick={(v) => onNode({ anim: v === 'none' ? null : v })} />
        <button type="button" className={`fi-toggle ${node.glow ? 'on' : ''}`} aria-pressed={!!node.glow} onClick={() => onNode({ glow: !node.glow })}><Sparkles size={16} /> Brilho {node.glow ? 'ligado' : 'desligado'}</button>

        <div className="fi-sep" />
        <button type="button" className={`fi-toggle ${asTask ? 'on' : ''}`} aria-pressed={asTask} onClick={() => onStep({ enabled: !asTask })}>
          {asTask ? '✓ Vira tarefa na agenda' : 'Não vira tarefa (só desenho)'}
        </button>

        {asTask && (
          <>
            <label className="fi-lbl">Título da tarefa</label>
            <Commit value={s.title ?? ''} onCommit={(v) => onStep({ title: v })} maxLength={200} placeholder={node.label || 'Igual ao nome do bloco'} />

            <label className="fi-lbl">Quando repete</label>
            <Chips value={repeat} options={(Object.keys(REPEAT_LABEL) as Repeat[]).map((v) => ({ v, l: REPEAT_LABEL[v] }))} onPick={(v) => onStep({ repeat: v })} />
            {repeat === 'weekly' && (
              <div className="fi-chips" style={{ marginTop: 6 }}>
                {WEEKDAY_SHORT.map((l, i) => (
                  <button key={l} type="button" className={`fi-chip ${dayPicked(i + 1) ? 'on' : ''}`} aria-pressed={dayPicked(i + 1)}
                    onClick={() => onStep({ weekdays: dayPicked(i + 1) ? (s.weekdays ?? []).filter((d) => d !== i + 1) : [...(s.weekdays ?? []), i + 1] })}>{l}</button>
                ))}
              </div>
            )}

            <div className="fi-two">
              {repeat === 'none' && (
                <div><label className="fi-lbl">Dias depois do anterior</label>
                  <input className="input" type="number" min={0} max={1500} value={s.days ?? ''} placeholder="auto"
                    onChange={(e) => onStep({ days: e.target.value === '' ? undefined : Math.max(0, Math.min(1500, Math.floor(Number(e.target.value)))) })} onKeyDown={(e) => e.stopPropagation()} /></div>
              )}
              <div><label className="fi-lbl">Horário</label>
                <input className="input" type="time" value={s.time ?? ''} onChange={(e) => onStep({ time: e.target.value || null })} onKeyDown={(e) => e.stopPropagation()} /></div>
            </div>

            <label className="fi-lbl">Urgência</label>
            <Chips value={s.level ?? 1} options={[{ v: 1, l: '1 · Normal' }, { v: 2, l: '2 · Importante' }, { v: 3, l: '3 · Urgente' }]} onPick={(v) => onStep({ level: v as 1 | 2 | 3 })} />

            <label className="fi-lbl">Passo a passo (um por linha)</label>
            <Commit multiline value={s.list ?? ''} onCommit={(v) => onStep({ list: v })} placeholder={'Ex.:\nSe apresentar\nPerguntar o que ele precisa'} maxLength={3000} />
            <label className="fi-lbl">Anotações</label>
            <Commit multiline value={s.notes ?? ''} onCommit={(v) => onStep({ notes: v })} placeholder="Roteiro, argumentos, links…" maxLength={3000} />
          </>
        )}

        <div className="fi-sep" />
        <label className="fi-lbl">Próximo passo sugerido</label>
        <div className="fi-chips">
          {sugs.map(([t, l]) => <button key={t + l} type="button" className="fi-chip sug" onClick={() => onAddNext(t, l)}><Plus size={13} /> {l}</button>)}
        </div>
      </div>
    </aside>
  );
}
