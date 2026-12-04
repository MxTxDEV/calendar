import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Repeat } from 'lucide-react';
import { Modal } from './Modal';
import { api, ApiError } from '../lib/api';
import { todayIn } from '../lib/dates';
import { ICON_BY_KEY, type FlowData, type FlowEdge, type FlowNode } from '../lib/flow';
import { REPEAT_LABEL, WEEKDAY_SHORT, buildPlan } from '../lib/flowPlan';
import { TEMPLATES, TEMPLATE_GROUPS } from '../lib/flowTemplates';
import { useClients } from '../lib/finance';
import { useSettings } from '../lib/queries';
import { useUI } from '../lib/ui';

interface Over { on?: boolean; date?: string; time?: string | null }

/** Transforma o passo a passo do fluxo em tarefas (e rotinas) na agenda. */
export function ScheduleDialog({ flowId, nodes, edges, linkedCount, onClose }: { flowId: string; nodes: FlowNode[]; edges: FlowEdge[]; linkedCount: number; onClose: () => void }) {
  const { toast } = useUI();
  const qc = useQueryClient();
  const { data: settings } = useSettings();
  const clients = useClients();
  const today = todayIn(settings?.timezone ?? 'America/Sao_Paulo');
  const [start, setStart] = useState(today);
  const [skipWeekends, setSkip] = useState(false);
  const [clientId, setClientId] = useState('');
  const [replace, setReplace] = useState(linkedCount > 0);
  const [over, setOver] = useState<Record<string, Over>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const plan = useMemo(() => buildPlan(nodes, edges, start || today, { skipWeekends }), [nodes, edges, start, today, skipWeekends]);
  const rows = plan.map((p) => ({ ...p, on: over[p.nodeId]?.on ?? true, date: over[p.nodeId]?.date ?? p.date, time: over[p.nodeId]?.time !== undefined ? over[p.nodeId]!.time! : p.time }));
  const picked = rows.filter((r) => r.on);
  const set = (id: string, patch: Over) => setOver((o) => ({ ...o, [id]: { ...o[id], ...patch } }));

  async function submit() {
    setBusy(true);
    try {
      const r = await api<{ tasks: unknown[] }>(`/workflows/${flowId}/schedule`, {
        method: 'POST',
        body: {
          replace, clientId: clientId || null,
          items: picked.map((p) => ({ nodeId: p.nodeId, title: p.title, date: p.date, time: p.time || null, level: p.level, notes: p.notes, checklist: p.checklist, recurrence: p.recurrence })),
        },
      });
      qc.invalidateQueries();
      setDone(r.tasks.length);
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Não foi possível criar as tarefas.', { kind: 'error' }); }
    setBusy(false);
  }

  if (done !== null) {
    return (
      <Modal title="Pronto!" onClose={onClose} footer={<><button className="btn grow" onClick={onClose}>Continuar editando</button><Link className="btn primary grow" to="/calendario" onClick={onClose}>Ver na agenda</Link></>}>
        <div className="sheet-body"><p><b>{done} {done === 1 ? 'tarefa criada' : 'tarefas criadas'}</b> na lista “Fluxos”, com lembretes e notificações. Conforme você concluir cada uma, o bloco correspondente aparece marcado no quadro.</p></div>
      </Modal>
    );
  }

  return (
    <Modal title="Colocar o passo a passo na agenda" onClose={onClose}
      footer={<><button className="btn grow" onClick={onClose}>Cancelar</button><button className="btn primary grow" onClick={submit} disabled={busy || !picked.length}><CalendarPlus size={17} /> {busy ? 'Criando…' : `Criar ${picked.length} ${picked.length === 1 ? 'tarefa' : 'tarefas'}`}</button></>}>
      <div className="sheet-body">
        {!plan.length ? <p className="muted">Nenhum bloco deste fluxo vira tarefa. Selecione um bloco e ligue “Vira tarefa na agenda”.</p> : (
          <>
            <div className="fi-two">
              <div className="field"><label htmlFor="fs-start">Começar em</label><input id="fs-start" className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div>
              <div className="field"><label htmlFor="fs-client">Cliente (opcional)</label>
                <select id="fs-client" className="input" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                  <option value="">Nenhum</option>
                  {clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></div>
            </div>
            <label className="check-line"><input type="checkbox" checked={skipWeekends} onChange={(e) => setSkip(e.target.checked)} /> Pular sábados e domingos nas datas dos passos</label>
            {linkedCount > 0 && <label className="check-line"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Substituir as {linkedCount} tarefas pendentes que já criei deste fluxo (não duplica)</label>}

            <div className="fs-list">
              {rows.map((r) => (
                <div key={r.nodeId} className={`fs-row ${r.on ? '' : 'off'}`}>
                  <input type="checkbox" checked={r.on} onChange={(e) => set(r.nodeId, { on: e.target.checked })} aria-label={`Criar “${r.title}”`} />
                  <span className="fs-num">{r.order}</span>
                  <div className="fs-main">
                    <b>{r.title}</b>
                    <div className="xs muted">
                      {r.recurrence ? <><Repeat size={11} /> {REPEAT_LABEL[r.repeat]}{r.repeat === 'weekly' ? ` (${r.weekdays.map((d) => WEEKDAY_SHORT[d - 1]).join(', ')})` : ''}</> : null}
                      {r.checklist.length ? ` ${r.recurrence ? '· ' : ''}${r.checklist.length} ${r.checklist.length === 1 ? 'item' : 'itens'}` : ''}
                      {r.level === 3 ? ' · urgente' : r.level === 2 ? ' · importante' : ''}
                    </div>
                  </div>
                  <input className="input fs-date" type="date" value={r.date} onChange={(e) => set(r.nodeId, { date: e.target.value })} aria-label="Data" />
                  <input className="input fs-time" type="time" value={r.time ?? ''} onChange={(e) => set(r.nodeId, { time: e.target.value || null })} aria-label="Horário" />
                </div>
              ))}
            </div>
            <p className="xs muted">Passos com repetição viram lembretes recorrentes (rotina). Os demais seguem a ordem das setas, somando os “dias depois do anterior”. Último dia da sequência: {rows.reduce((m, r) => (r.date > m ? r.date : m), start).split('-').reverse().join('/')}.</p>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Modelos e sugestões de fluxo, para começar ou acrescentar ao quadro. */
export function TemplatesDialog({ hasContent, onPick, onClose }: { hasContent: boolean; onPick: (data: FlowData, mode: 'replace' | 'add') => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const list = TEMPLATES.filter((t) => t.key !== 'blank' && (!q.trim() || `${t.name} ${t.description} ${t.group}`.toLowerCase().includes(q.trim().toLowerCase())));
  const chosen = TEMPLATES.find((t) => t.key === sel);
  return (
    <Modal title="Sugestões de fluxo" onClose={onClose}
      footer={hasContent
        ? <><button className="btn grow" disabled={!chosen} onClick={() => chosen && onPick(chosen.data(), 'add')}>Adicionar ao quadro</button><button className="btn primary grow" disabled={!chosen} onClick={() => chosen && onPick(chosen.data(), 'replace')}>Substituir tudo</button></>
        : <button className="btn primary grow" disabled={!chosen} onClick={() => chosen && onPick(chosen.data(), 'replace')}>Usar este modelo</button>}>
      <div className="sheet-body">
        <input className="input" placeholder="Buscar: rotina, venda, ligar, conteúdo…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar modelo" />
        <TemplateList list={list} sel={sel} setSel={setSel} />
      </div>
    </Modal>
  );
}

export function TemplateList({ list, sel, setSel }: { list: typeof TEMPLATES; sel: string | null; setSel: (k: string) => void }) {
  return (
    <div className="col" style={{ marginTop: 10 }}>
      {TEMPLATE_GROUPS.map((g) => {
        const items = list.filter((t) => t.group === g);
        if (!items.length) return null;
        return (
          <div key={g}>
            <div className="fp-group">{g}</div>
            {items.map((t) => {
              const d = t.data();
              const types = [...new Set(d.nodes.map((n) => n.type))].slice(0, 7);
              return (
                <button key={t.key} type="button" className="list-row group tpl-row" style={{ borderRadius: 12, marginBottom: 6, boxShadow: sel === t.key ? 'inset 0 0 0 2px var(--accent)' : undefined }} onClick={() => setSel(t.key)} aria-pressed={sel === t.key}>
                  <span className="name"><b>{t.name}</b><div className="small muted">{t.description}</div>
                    <div className="tpl-icons">{types.map((k) => { const def = ICON_BY_KEY.get(k); return def ? <span key={k} style={{ background: def.color }}><def.icon size={12} color="#fff" /></span> : null; })}<span className="xs muted">{d.nodes.length} blocos</span></div>
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
