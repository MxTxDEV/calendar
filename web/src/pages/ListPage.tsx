import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, CalendarCheck, ChevronLeft, Clock, Mic, Pencil, Plus, Sparkles } from 'lucide-react';
import { CategoryEditor } from './Settings';
import { ReminderRow } from '../components/ReminderRow';
import { api, ApiError } from '../lib/api';
import { CategoryIcon } from '../lib/category-icons';
import { cap, longDate, relativeDay, timeRange } from '../lib/dates';
import { useCategoryMap, useToggleDone } from '../lib/hooks';
import { useCategories, useDashboard, useReminders } from '../lib/queries';
import { isSmart, SMART, smartItems } from '../lib/smart';
import type { Category, Draft, Occurrence } from '../lib/types';
import { useUI } from '../lib/ui';
import { useQueryClient } from '@tanstack/react-query';

interface Section { key: string; title?: string; color?: string; items: Occurrence[]; danger?: boolean }

function groupBy<T>(items: T[], key: (t: T) => string) {
  const m = new Map<string, T[]>();
  for (const i of items) (m.get(key(i)) ?? m.set(key(i), []).get(key(i))!).push(i);
  return m;
}

function TodaySummary() {
  const { data: dash } = useDashboard();
  const { openView } = useUI();
  if (!dash) return null;
  const { stats } = dash;
  return (
    <div className="card hero">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div><div className="eyebrow">Resumo de hoje · {longDate(dash.today)}</div><div style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.03em' }} className="nums">{stats.progress}%</div></div>
        <div className="small muted center">{stats.done} de {stats.total} concluídos{stats.overdue > 0 && <div style={{ color: 'var(--danger)' }}>{stats.overdue} atrasado{stats.overdue > 1 ? 's' : ''}</div>}</div>
      </div>
      <div className="progress" role="progressbar" aria-valuenow={stats.progress} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${stats.progress}%` }} /></div>
      {dash.next ? (
        <button className="next-card" onClick={() => openView(dash.next)}>
          <Clock size={20} color="var(--accent)" />
          <div className="grow"><div className="xs muted">Próximo · {relativeDay(dash.next.date, dash.today)}, {timeRange(dash.next)}</div><div style={{ fontWeight: 600 }}>{dash.next.title}</div></div>
        </button>
      ) : (
        <div className="next-card"><Sparkles size={20} color="var(--accent)" /><span className="muted small">Nenhum compromisso com horário pela frente.</span></div>
      )}
    </div>
  );
}

export function ListPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data } = useReminders();
  const { data: categories = [] } = useCategories();
  const cats = useCategoryMap();
  const toggle = useToggleDone();
  const { openView, openVoice, toast } = useUI();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);

  const smart = isSmart(id) ? SMART[id] : null;
  const category = !smart ? categories.find((c) => c.id === id) : undefined;

  const sections = useMemo<Section[]>(() => {
    if (!data) return [];
    const today = data.today;
    if (smart && isSmart(id)) {
      const items = smartItems(id, data);
      if (id === 'hoje') {
        const late = items.filter((o) => o.date < today);
        const now = items.filter((o) => o.date === today);
        return [
          ...(late.length ? [{ key: 'late', title: 'Atrasados', items: late, danger: true }] : []),
          { key: 'today', title: late.length ? 'Hoje' : undefined, items: now },
        ];
      }
      if (id === 'agendados') return [...groupBy(items, (o) => o.date)].map(([d, list]) => ({ key: d, title: `${cap(relativeDay(d, today))} · ${longDate(d)}`, items: list }));
      if (id === 'todos') {
        return [...groupBy(items, (o) => o.categoryId ?? '')].map(([cid, list]) => {
          const c = cid ? cats.get(cid) : undefined;
          return { key: cid || 'none', title: c?.name ?? 'Sem lista', color: c?.color, items: list };
        });
      }
      if (id === 'concluidos') return [...groupBy(items, (o) => (o.completedAt ?? '').slice(0, 10))].map(([d, list]) => ({ key: d, title: d ? `Concluídos ${d.split('-').reverse().join('/')}` : 'Concluídos', items: list }));
      return [{ key: 'all', items }];
    }
    return [{ key: 'list', items: data.open.filter((o) => o.categoryId === id) }];
  }, [data, id, smart, cats]);

  if (!smart && categories.length && !category) return <Navigate to="/" replace />;
  if (!data) return <div className="skeleton" style={{ height: 300 }} />;

  const color = smart?.color ?? category?.color ?? 'var(--accent)';
  const title = smart?.title ?? category?.name ?? '';
  const total = sections.reduce((n, s) => n + s.items.length, 0);
  const doneHere = !smart ? data.completed.filter((o) => o.categoryId === id) : [];
  const canAdd = id !== 'concluidos';

  async function quickAdd(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const r = await api<{ draft: Draft; task: Occurrence }>('/reminders/quick', { method: 'POST', body: { text: t, categoryId: category?.id ?? null } });
      setText('');
      const when = r.draft.found.date || r.draft.found.time ? ` — ${relativeDay(r.task.date, data!.today).toLowerCase()}${r.task.startTime ? ` ${r.task.startTime}` : ''}` : '';
      toast(`Criado: ${r.task.title}${when}${r.task.level > 1 ? ` · urgência ${r.task.level}` : ''}`);
      qc.invalidateQueries({ queryKey: ['reminders'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['occ'] });
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Não foi possível criar.', { kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Link to="/" className="backlink"><ChevronLeft size={24} /> Listas</Link>
      <div className="page-head" style={{ alignItems: 'center' }}>
        <div className="row" style={{ gap: 12 }}>
          {category && <span style={{ width: 40, height: 40, borderRadius: '50%', background: color, color: '#fff', display: 'grid', placeItems: 'center' }}><CategoryIcon name={category.icon} size={20} /></span>}
          <h1 className="list-title" style={{ color }}>{title}</h1>
        </div>
        <div className="row">
          {category && <button className="icon-btn" aria-label="Editar lista" onClick={() => setEditing(category)}><Pencil size={19} /></button>}
          <span className="list-count nums" style={{ color }}>{total}</span>
        </div>
      </div>

      {id === 'hoje' && <TodaySummary />}

      {total === 0 && !(canAdd) ? null : null}
      {sections.map((s) =>
        s.items.length === 0 && sections.length > 1 ? null : (
          <div key={s.key} style={{ marginBottom: 8 }}>
            {s.title && (
              <div className="group-title row" style={{ color: s.danger ? 'var(--danger)' : s.color ?? undefined, gap: 6 }}>
                {s.danger && <AlertTriangle size={14} />}{s.title}
              </div>
            )}
            {s.items.length > 0 && (
              <div className="group">
                {s.items.map((t, i) => (
                  <ReminderRow key={t.id} index={i} task={t} today={data.today} category={t.categoryId ? cats.get(t.categoryId) : undefined}
                    showDate={id !== 'hoje' || !!s.danger} showList={smart != null && id !== 'todos'} onOpen={() => openView(t)} onToggle={() => toggle(t)} />
                ))}
              </div>
            )}
          </div>
        ),
      )}

      {total === 0 && (
        <div className="group"><div className="empty"><div className="ico"><CalendarCheck size={22} /></div><b>{id === 'concluidos' ? 'Nada concluído ainda' : 'Nada por aqui'}</b>
          <p className="small">{id === 'hoje' ? 'Seu dia está livre de compromissos.' : 'Adicione um lembrete abaixo ou use o microfone.'}</p></div></div>
      )}

      {canAdd && (
        <form className="group" style={{ marginTop: 12 }} onSubmit={quickAdd}>
          <div className="quick">
            <span className="plus"><Plus size={14} /></span>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nova lembrança — ex.: ligar pro banco amanhã 14h urgente" aria-label="Nova lembrança" enterKeyHint="done" />
            <button type="button" className="icon-btn" aria-label="Ditar por voz" onClick={() => openVoice({ categoryId: category?.id ?? null })}><Mic size={20} /></button>
          </div>
        </form>
      )}

      {!smart && doneHere.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <button className="btn ghost sm" onClick={() => setShowDone((v) => !v)}>{showDone ? 'Ocultar' : 'Mostrar'} concluídos ({doneHere.length})</button>
          {showDone && (
            <div className="group" style={{ marginTop: 8 }}>
              {doneHere.map((t, i) => <ReminderRow key={t.id} index={i} task={t} today={data.today} category={category} showDate onOpen={() => openView(t)} onToggle={() => toggle(t)} />)}
            </div>
          )}
        </div>
      )}
      {editing && <CategoryEditor category={editing} onClose={() => { setEditing(null); if (!categories.find((c) => c.id === editing.id)) nav('/'); }} />}
    </>
  );
}
