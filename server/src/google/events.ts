import crypto from 'node:crypto';
import { DateTime } from 'luxon';
import { query } from '../db/pool.js';
import { levelOf } from '../lib/nlp.js';
import type { ExceptionRow, TaskRow } from '../lib/occurrences.js';
import { expandDates, type Recurrence } from '../lib/recurrence.js';
import { addDays, hhmm } from '../lib/time.js';

export interface GEvent {
  summary: string;
  description: string;
  start: { dateTime?: string; date?: string; timeZone?: string };
  end: { dateTime?: string; date?: string; timeZone?: string };
  recurrence?: string[];
  colorId: string;
  reminders: { useDefault: false; overrides: never[] };
  source: { title: string; url: string };
  extendedProperties: { private: { mydayKey: string } };
}

export interface Desired { key: string; event: GEvent; hash: string }

const COLOR = { done: '8', 1: '9', 2: '5', 3: '11' } as const; // grafite, mirtilo, banana, tomate
const DEFAULT_MINUTES = 45;
const WD = ['', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/** Id determinístico (base32hex) para que criar o mesmo evento duas vezes nunca duplique. */
export function eventIdFor(userId: string, key: string) {
  return 'md' + crypto.createHash('sha1').update(`${userId}:${key}`).digest('hex').slice(0, 30);
}

const compact = (d: string) => d.replace(/-/g, '');
const addMin = (t: string, m: number) => {
  const total = Math.min(23 * 60 + 59, Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) + m);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

export function rrule(rule: Recurrence, startDate: string, timed: boolean, tz: string): string {
  const parts = [`FREQ=${rule.freq.toUpperCase()}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === 'weekly') {
    const days = rule.byWeekday?.length ? rule.byWeekday : [DateTime.fromISO(startDate).weekday];
    parts.push(`BYDAY=${days.map((d) => WD[d]).join(',')}`);
  }
  if (rule.freq === 'monthly') parts.push(`BYMONTHDAY=${Number(startDate.slice(8, 10))}`);
  if (rule.until) {
    parts.push(
      timed
        ? `UNTIL=${DateTime.fromISO(`${rule.until}T23:59:59`, { zone: tz }).toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'")}`
        : `UNTIL=${compact(rule.until)}`,
    );
  }
  if (rule.count) parts.push(`COUNT=${rule.count}`);
  return `RRULE:${parts.join(';')}`;
}

function build(opts: {
  key: string; task: TaskRow; date: string; start: string | null; end: string | null; tz: string; appUrl: string; done: boolean;
  recurrence?: string[];
}): GEvent {
  const { task, date, start, tz } = opts;
  const level = levelOf(task.priority);
  const lines = [task.description, task.notes].filter(Boolean);
  const label = level === 3 ? 'Urgente' : level === 2 ? 'Média' : 'Baixa';
  lines.push(`Urgência ${level} (${label}) · MyDay`);
  const event: GEvent = {
    summary: `${opts.done ? '✓ ' : ''}${task.title}`,
    description: lines.join('\n\n'),
    start: {},
    end: {},
    colorId: opts.done ? COLOR.done : COLOR[level],
    // os avisos ficam por conta do MyDay (evita notificação duplicada do Google)
    reminders: { useDefault: false, overrides: [] },
    source: { title: 'MyDay', url: `${opts.appUrl}/calendario?view=day&date=${date}` },
    extendedProperties: { private: { mydayKey: opts.key } },
  };
  if (start) {
    const end = opts.end && opts.end > start ? opts.end : addMin(start, DEFAULT_MINUTES);
    event.start = { dateTime: `${date}T${start}:00`, timeZone: tz };
    event.end = { dateTime: `${date}T${end}:00`, timeZone: tz };
  } else {
    event.start = { date };
    event.end = { date: addDays(date, 1) };
  }
  if (opts.recurrence) event.recurrence = opts.recurrence;
  return event;
}

const hashOf = (e: GEvent) => crypto.createHash('sha1').update(JSON.stringify(e)).digest('hex');

export async function buildDesired(userId: string, tz: string, today: string, appUrl: string, syncAllDay: boolean): Promise<Desired[]> {
  const from = addDays(today, -30);
  const to = addDays(today, 400);
  const { rows: tasks } = await query<TaskRow>(
    `SELECT * FROM tasks WHERE user_id = $1 AND source IS NULL AND (
       (recurrence IS NULL AND date BETWEEN $2 AND $3)
       OR (recurrence IS NOT NULL AND date <= $3 AND (recurrence->>'until' IS NULL OR (recurrence->>'until')::date >= $2)))`,
    [userId, from, to],
  );
  const recurringIds = tasks.filter((t) => t.recurrence).map((t) => t.id);
  const exByTask = new Map<string, ExceptionRow[]>();
  if (recurringIds.length) {
    const { rows } = await query<ExceptionRow>('SELECT * FROM task_exceptions WHERE task_id = ANY($1)', [recurringIds]);
    for (const e of rows) (exByTask.get(e.task_id) ?? exByTask.set(e.task_id, []).get(e.task_id)!).push(e);
  }

  const out: Desired[] = [];
  const push = (key: string, event: GEvent) => out.push({ key, event, hash: hashOf(event) });

  for (const t of tasks) {
    const start = hhmm(t.start_time);
    const end = hhmm(t.end_time);
    if (!start && !syncAllDay) continue;

    if (!t.recurrence) {
      push(`t:${t.id}`, build({ key: `t:${t.id}`, task: t, date: t.date, start, end, tz, appUrl, done: t.status === 'done' }));
      continue;
    }

    const rule = t.recurrence;
    // o DTSTART precisa ser a primeira ocorrência real (ex.: "toda segunda" iniciada numa terça)
    const first = expandDates(t.date, rule, t.date, addDays(t.date, 800))[0] ?? t.date;
    const exs = (exByTask.get(t.id) ?? []).filter((e) => e.occurrence_date >= first);
    const excluded = exs.filter((e) => e.deleted || e.new_date || e.time_overridden).map((e) => e.occurrence_date);
    const recurrence = [rrule(rule, first, !!start, tz)];
    if (excluded.length) {
      recurrence.push(
        start
          ? `EXDATE;TZID=${tz}:${excluded.map((d) => `${compact(d)}T${start.replace(':', '')}00`).join(',')}`
          : `EXDATE;VALUE=DATE:${excluded.map(compact).join(',')}`,
      );
    }
    push(`t:${t.id}`, build({ key: `t:${t.id}`, task: t, date: first, start, end, tz, appUrl, done: false, recurrence }));

    // ocorrências reagendadas viram eventos avulsos
    for (const e of exs) {
      if (e.deleted || !(e.new_date || e.time_overridden)) continue;
      const s = hhmm(e.time_overridden ? e.new_start_time : t.start_time);
      const en = hhmm(e.time_overridden ? e.new_end_time : t.end_time);
      if (!s && !syncAllDay) continue;
      const key = `o:${t.id}:${e.occurrence_date}`;
      push(key, build({ key, task: t, date: e.new_date ?? e.occurrence_date, start: s, end: en, tz, appUrl, done: e.status === 'done' }));
    }
  }
  return out;
}
