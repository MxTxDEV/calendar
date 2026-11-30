import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { ReminderRow } from '../components/ReminderRow';
import { TimeGrid } from '../components/TimeGrid';
import {
  addDays, addMonths, cap, dayNum, endOfMonth, longDate, monthGrid, monthTitle, nowTimeIn, startOfMonth, startOfWeek, todayIn, weekTitle, weekdayLong, weekdayShort,
} from '../lib/dates';
import { useCategoryMap, useToggleDone } from '../lib/hooks';
import { LEVELS } from '../lib/level';
import { useOccurrences, useSettings } from '../lib/queries';
import type { Occurrence } from '../lib/types';
import { useUI } from '../lib/ui';

type View = 'day' | 'week' | 'month';
type Filter = 'all' | 1 | 2 | 3;

export function CalendarPage() {
  const { data: settings } = useSettings();
  const tz = settings?.timezone ?? 'America/Sao_Paulo';
  const today = todayIn(tz);
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') as View) || settings?.defaultView || 'week';
  const date = params.get('date') || today;
  const cats = useCategoryMap();
  const toggle = useToggleDone();
  const { openView, openNewTask } = useUI();
  const [filter, setFilter] = useState<Filter>('all');
  const [tick, setTick] = useState(0);

  // atualiza a linha do "agora" a cada minuto
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 60_000); return () => clearInterval(t); }, []);
  const nowTime = useMemo(() => nowTimeIn(tz), [tz, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const nowMinutes = Number(nowTime.slice(0, 2)) * 60 + Number(nowTime.slice(3, 5));

  const set = (next: { view?: View; date?: string }) => {
    const p = new URLSearchParams(params);
    if (next.view) p.set('view', next.view);
    if (next.date) p.set('date', next.date);
    setParams(p);
  };

  const range = useMemo(() => {
    if (view === 'day') return { from: date, to: date };
    if (view === 'week') { const s = startOfWeek(date); return { from: s, to: addDays(s, 6) }; }
    const g = monthGrid(date);
    return { from: g[0], to: g[g.length - 1] };
  }, [view, date]);

  const { data: occ = [], isFetching } = useOccurrences(range.from, range.to);
  const filtered = useMemo(() => (filter === 'all' ? occ : occ.filter((o) => o.level === filter)), [occ, filter]);
  const byDay = useMemo(() => {
    const m = new Map<string, Occurrence[]>();
    for (const o of filtered) (m.get(o.date) ?? m.set(o.date, []).get(o.date)!).push(o);
    return m;
  }, [filtered]);

  // abre o lembrete indicado pela notificação (?task=<id>)
  const taskParam = params.get('task');
  useEffect(() => {
    if (!taskParam) return;
    const found = occ.find((o) => o.id === taskParam);
    if (found) {
      openView(found);
      const p = new URLSearchParams(params);
      p.delete('task');
      setParams(p, { replace: true });
    }
  }, [taskParam, occ]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = (dir: -1 | 1) => set({ date: view === 'day' ? addDays(date, dir) : view === 'week' ? addDays(date, 7 * dir) : addMonths(date, dir) });
  const title = view === 'day' ? longDate(date) : view === 'week' ? weekTitle(startOfWeek(date)) : monthTitle(date);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(date), i));
  const urgentCount = occ.filter((o) => o.level === 3 && o.status !== 'done').length;

  const rows = (list: Occurrence[]) =>
    list.map((t, i) => <ReminderRow key={t.id} index={i} task={t} today={today} category={t.categoryId ? cats.get(t.categoryId) : undefined} onOpen={() => openView(t)} onToggle={() => toggle(t)} />);

  const color = (o: Occurrence) => (o.categoryId ? cats.get(o.categoryId)?.color : undefined) ?? 'var(--border-strong)';

  return (
    <>
      <div className="cal-toolbar">
        <div className="cal-title" aria-live="polite">{title}{isFetching && <span className="faint xs" style={{ marginLeft: 8 }}>•</span>}</div>
        <div className="seg" role="tablist" aria-label="Visualização">
          {([['day', 'Dia'], ['week', 'Semana'], ['month', 'Mês']] as const).map(([v, l]) => (
            <button key={v} className={view === v ? 'on' : ''} role="tab" aria-selected={view === v} onClick={() => set({ view: v })}>{l}</button>
          ))}
        </div>
        <div className="row" style={{ gap: 2 }}>
          <button className="icon-btn" onClick={() => step(-1)} aria-label="Anterior"><ChevronLeft size={22} /></button>
          <button className="btn sm" onClick={() => set({ date: today })}>Hoje</button>
          <button className="icon-btn" onClick={() => step(1)} aria-label="Próximo"><ChevronRight size={22} /></button>
        </div>
      </div>

      <div className="filter-row" role="group" aria-label="Filtrar por urgência">
        <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>Todas</button>
        {[...LEVELS].reverse().map((l) => (
          <button key={l.n} className={`chip ${filter === l.n ? 'on' : ''}`} onClick={() => setFilter(filter === l.n ? 'all' : l.n)} aria-pressed={filter === l.n}>
            <b style={{ color: filter === l.n ? '#fff' : l.color, letterSpacing: '-0.08em' }}>{l.mark}</b> {l.n} · {l.label}
          </button>
        ))}
        {urgentCount > 0 && <span className="badge danger" style={{ alignSelf: 'center', marginLeft: 4 }}>{urgentCount} urgente{urgentCount > 1 ? 's' : ''} no período</span>}
      </div>

      {view === 'day' && (
        <TimeGrid days={[date]} byDay={byDay} today={today} nowMinutes={nowMinutes} cats={cats} onOpen={openView} onSlot={(d, t) => openNewTask({ date: d, startTime: t })} compact />
      )}

      {view === 'week' && (
        <>
          <div className="only-desktop">
            <TimeGrid days={weekDays} byDay={byDay} today={today} nowMinutes={nowMinutes} cats={cats} onOpen={openView} onSlot={(d, t) => openNewTask({ date: d, startTime: t })} />
          </div>
          <div className="only-mobile">
            {weekDays.map((d) => {
              const items = byDay.get(d) ?? [];
              return (
                <div key={d} style={{ marginBottom: 6 }}>
                  <div className="group-title row" style={{ color: d === today ? 'var(--accent)' : undefined, justifyContent: 'space-between' }} onClick={() => set({ view: 'day', date: d })}>
                    <span>{cap(weekdayLong(d))} · {dayNum(d)}</span>{d === today && <span className="badge accent">Hoje</span>}
                  </div>
                  <div className="group">
                    {items.length ? rows(items) : <div className="empty small" style={{ padding: 14 }}>Livre</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {view === 'month' && (
        <>
          <div className="month" role="grid">
            {['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((w) => <div className="hd" key={w}>{w}</div>)}
            {monthGrid(date).map((d) => {
              const items = byDay.get(d) ?? [];
              const inMonth = d >= startOfMonth(date) && d <= endOfMonth(date);
              return (
                <button key={d} className={`cell ${d === today ? 'today' : ''} ${d === date ? 'sel' : ''} ${inMonth ? '' : 'out'}`}
                  onClick={() => set({ date: d })} onDoubleClick={() => set({ view: 'day', date: d })} aria-label={`${dayNum(d)}, ${items.length} lembretes`}>
                  <span className="n">{dayNum(d)}</span>
                  {items.slice(0, 3).map((t) => (
                    <span key={t.id} className="pill truncate" style={{ ['--c' as any]: color(t), opacity: t.status === 'done' ? 0.5 : 1 }}>
                      {t.level > 1 && <span className={`lvl-mark l${t.level}`}>{LEVELS[t.level - 1].mark} </span>}{t.startTime ? `${t.startTime} ` : ''}{t.title}
                    </span>
                  ))}
                  {items.length > 3 && <span className="pill faint">+{items.length - 3}</span>}
                  <span className="dots">{items.slice(0, 6).map((t) => <i key={t.id} style={{ background: t.level === 3 ? 'var(--danger)' : color(t) }} />)}</span>
                </button>
              );
            })}
          </div>
          <section className="section">
            <div className="section-head"><h2>{longDate(date)}</h2><button className="btn sm" onClick={() => set({ view: 'day', date })}>Abrir dia</button></div>
            <div className="group">
              {(byDay.get(date) ?? []).length === 0 ? (
                <div className="empty"><div className="ico"><CalendarCheck size={22} /></div><p className="small">Nenhum lembrete neste dia.</p></div>
              ) : rows(byDay.get(date)!)}
            </div>
          </section>
        </>
      )}
    </>
  );
}
