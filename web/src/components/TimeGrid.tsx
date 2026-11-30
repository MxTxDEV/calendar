import { useEffect, useMemo, useRef } from 'react';
import type { Category, Occurrence } from '../lib/types';
import { cap, dayNum, weekdayShort } from '../lib/dates';
import { LEVELS } from '../lib/level';

const HH = 52; // altura de cada hora (px)
const DEFAULT_MIN = 45;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

interface Placed { o: Occurrence; start: number; end: number; col: number; cols: number }

/** Distribui eventos sobrepostos lado a lado (como no Google Calendar). */
function layout(list: Occurrence[]): Placed[] {
  const evs = list
    .filter((o) => o.startTime)
    .map((o) => {
      const start = toMin(o.startTime!);
      const end = Math.min(1440, Math.max(start + 20, o.endTime ? toMin(o.endTime) : start + DEFAULT_MIN));
      return { o, start, end, col: 0, cols: 1 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  let group: Placed[] = [];
  let groupEnd = -1;
  const flush = () => {
    const cols = group.reduce((m, e) => Math.max(m, e.col + 1), 1);
    group.forEach((e) => (e.cols = cols));
    group = [];
  };
  for (const e of evs) {
    if (group.length && e.start >= groupEnd) { flush(); groupEnd = -1; }
    const used = new Set(group.filter((g) => g.end > e.start).map((g) => g.col));
    let c = 0;
    while (used.has(c)) c++;
    e.col = c;
    group.push(e);
    groupEnd = Math.max(groupEnd, e.end);
  }
  flush();
  return evs;
}

export function TimeGrid({
  days, byDay, today, nowMinutes, cats, onOpen, onSlot, compact,
}: {
  days: string[]; byDay: Map<string, Occurrence[]>; today: string; nowMinutes: number; cats: Map<string, Category>;
  onOpen: (o: Occurrence) => void; onSlot: (date: string, time: string) => void; compact?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const cols = `${compact ? 40 : 48}px repeat(${days.length}, minmax(0, 1fr))`;
  const color = (o: Occurrence) => (o.categoryId ? cats.get(o.categoryId)?.color : undefined) ?? 'var(--accent)';

  const firstHour = useMemo(() => {
    const mins = days.flatMap((d) => (byDay.get(d) ?? []).filter((o) => o.startTime).map((o) => toMin(o.startTime!)));
    const base = days.includes(today) ? Math.min(nowMinutes, ...(mins.length ? [Math.min(...mins)] : [nowMinutes])) : mins.length ? Math.min(...mins) : 8 * 60;
    return Math.max(0, Math.floor(base / 60) - 1);
  }, [days, byDay, today, nowMinutes]);

  useEffect(() => { if (scroller.current) scroller.current.scrollTop = firstHour * HH; }, [firstHour, days.join()]);

  const allDay = days.some((d) => (byDay.get(d) ?? []).some((o) => !o.startTime));

  return (
    <div className="tg" style={{ ['--hh' as any]: `${HH}px` }}>
      <div className="tg-head" style={{ gridTemplateColumns: cols }}>
        <div />
        {days.map((d) => (
          <div key={d} className={`tg-hcell ${d === today ? 'today' : ''}`}>
            {cap(weekdayShort(d))}<b className="nums">{dayNum(d)}</b>
          </div>
        ))}
      </div>
      {allDay && (
        <div className="tg-allday" style={{ gridTemplateColumns: cols }}>
          <div className="lab">dia todo</div>
          {days.map((d) => (
            <div className="cell" key={d}>
              {(byDay.get(d) ?? []).filter((o) => !o.startTime).map((o) => (
                <button key={o.id} className={`chip-ev ${o.status === 'done' ? 'done' : ''}`} style={{ ['--c' as any]: color(o) }} onClick={() => onOpen(o)}>
                  {o.level > 1 && <span className={`lvl-mark l${o.level}`}>{LEVELS[o.level - 1].mark}</span>}<span className="truncate">{o.title}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="tg-scroll" ref={scroller}>
        <div className="tg-body" style={{ gridTemplateColumns: cols, height: 24 * HH }}>
          <div className="tg-hours">
            {Array.from({ length: 23 }, (_, i) => <span key={i} style={{ top: (i + 1) * HH }}>{String(i + 1).padStart(2, '0')}:00</span>)}
          </div>
          {days.map((d) => {
            const placed = layout(byDay.get(d) ?? []);
            return (
              <div key={d} className={`tg-col ${d === today ? 'today' : ''}`}
                onClick={(e) => {
                  if (e.target !== e.currentTarget) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const mins = Math.max(0, Math.min(1410, Math.round(((e.clientY - rect.top) / HH) * 2) * 30));
                  onSlot(d, `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`);
                }}>
                {placed.map((p) => (
                  <button key={p.o.id} className={`tg-ev ${p.o.status === 'done' ? 'done' : ''} l${p.o.level}`}
                    style={{ ['--c' as any]: color(p.o), top: (p.start / 60) * HH + 1, height: Math.max(22, ((p.end - p.start) / 60) * HH - 2), left: `${(p.col / p.cols) * 100}%`, width: `calc(${100 / p.cols}% - 2px)` }}
                    onClick={(e) => { e.stopPropagation(); onOpen(p.o); }} title={`${p.o.startTime} ${p.o.title}`}>
                    <div className="t">{p.o.level > 1 && <span className={`lvl-mark l${p.o.level}`}>{LEVELS[p.o.level - 1].mark} </span>}{p.o.title}</div>
                    {p.end - p.start >= 40 && <div className="tm">{p.o.startTime}{p.o.endTime ? `–${p.o.endTime}` : ''}</div>}
                  </button>
                ))}
                {d === today && <div className="now-line" style={{ top: (nowMinutes / 60) * HH }} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
