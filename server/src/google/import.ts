import { DateTime } from 'luxon';
import { pool, query } from '../db/pool.js';
import { expandDates, type Recurrence } from '../lib/recurrence.js';
import { addDays, nowIn } from '../lib/time.js';
import { getSettings } from '../routes/settings.js';
import { accessTokenFor, gcal, GoogleError } from './client.js';

export interface GCalendar { id: string; name: string; primary: boolean; color: string | null; accessRole: string }
export interface ImportResult { imported: number; series: number; expanded: number; skippedExisting: number; skippedOther: number; calendars: number }

const WINDOW_DAYS = 365;
const EXPAND_DAYS = 90; // séries com regra não suportada viram ocorrências avulsas deste período
const MAX_EVENTS = 1500;
const GOOGLE_LIST_NAME = 'Google Calendar';

/* ------------------------------------------------------------------ */
/* Conversões                                                          */
/* ------------------------------------------------------------------ */
const WD: Record<string, number> = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };

/** Data/hora de um campo `start`/`end` do Google, no fuso do usuário. */
export function localOf(f: { dateTime?: string; date?: string } | undefined, tz: string): { date: string; time: string | null } | null {
  if (!f) return null;
  if (f.date) return { date: f.date, time: null };
  if (!f.dateTime) return null;
  const dt = DateTime.fromISO(f.dateTime, { setZone: true }).setZone(tz);
  if (!dt.isValid) return null;
  return { date: dt.toISODate()!, time: dt.toFormat('HH:mm') };
}

/** Converte RRULE/EXDATE do Google para a recorrência do MyDay (apenas regras simples). */
export function parseRecurrence(lines: string[] | undefined, tz: string): { rule: Recurrence; exdates: string[] } | null {
  const rr = lines?.find((l) => l.startsWith('RRULE:'));
  if (!rr) return null;
  const p = Object.fromEntries(rr.slice(6).split(';').map((kv) => kv.split('=') as [string, string]));
  const freq = ({ DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' } as Record<string, Recurrence['freq']>)[p.FREQ];
  if (!freq) return null;
  if (p.BYSETPOS || p.BYWEEKNO || p.BYYEARDAY || p.BYHOUR || p.BYMINUTE || p.BYSECOND) return null;
  const interval = p.INTERVAL ? Number(p.INTERVAL) : 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) return null;

  let byWeekday: number[] | undefined;
  if (p.BYDAY) {
    if (freq !== 'weekly') return null; // "1º segunda do mês" etc. não é suportado
    const days = p.BYDAY.split(',');
    if (!days.every((d) => d in WD)) return null;
    byWeekday = [...new Set(days.map((d) => WD[d]))].sort();
  }
  if (p.BYMONTHDAY && (freq !== 'monthly' || p.BYMONTHDAY.includes(',') || Number(p.BYMONTHDAY) < 1)) return null;
  if (p.BYMONTH && freq !== 'yearly') return null;

  let until: string | null = null;
  if (p.UNTIL) {
    const m = p.UNTIL.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
    if (!m) return null;
    until = m[4]
      ? DateTime.fromObject({ year: +m[1], month: +m[2], day: +m[3], hour: +m[4], minute: +m[5], second: +m[6] }, { zone: m[7] ? 'utc' : tz }).setZone(tz).toISODate()
      : `${m[1]}-${m[2]}-${m[3]}`;
  }
  const count = p.COUNT ? Number(p.COUNT) : null;
  if (count !== null && (!Number.isInteger(count) || count < 1 || count > 1000)) return null;

  const exdates: string[] = [];
  for (const l of lines!.filter((x) => x.startsWith('EXDATE'))) {
    const [head, vals] = l.split(':');
    const zone = /TZID=([^;:]+)/.exec(head)?.[1] ?? tz;
    for (const v of vals.split(',')) {
      const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
      if (!m) continue;
      exdates.push(
        m[4]
          ? DateTime.fromObject({ year: +m[1], month: +m[2], day: +m[3], hour: +m[4], minute: +m[5] }, { zone: m[7] ? 'utc' : zone }).setZone(tz).toISODate()!
          : `${m[1]}-${m[2]}-${m[3]}`,
      );
    }
  }
  return { rule: { freq, interval, byWeekday, until, count }, exdates };
}

export function cleanText(html: string | undefined) {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
}

function remindersOf(ev: any, defaults: number[], timed: boolean): number[] {
  const set = new Set<number>([0]);
  const r = ev.reminders;
  if (r && r.useDefault === false && Array.isArray(r.overrides)) {
    for (const o of r.overrides) if (o.method === 'popup' && Number.isFinite(o.minutes) && o.minutes >= 0 && o.minutes <= 86400) set.add(Math.round(o.minutes));
  } else {
    for (const m of defaults) set.add(m);
  }
  if (!timed) for (const m of [...set]) if (m > 0 && m < 1440) set.delete(m); // sem horário só faz sentido "no dia" / dias antes
  return [...set].sort((a, b) => a - b).slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Google                                                              */
/* ------------------------------------------------------------------ */
async function creds(uid: string) {
  const { rows } = await query(`SELECT refresh_token_enc, calendar_id, can_import FROM google_accounts WHERE user_id = $1 AND status = 'ok'`, [uid]);
  const a = rows[0];
  if (!a) throw new GoogleError(400, 'Google Calendar não está conectado.');
  if (!a.can_import) throw new GoogleError(403, 'Falta autorizar a leitura dos seus calendários. Toque em “Autorizar leitura”.');
  return { token: await accessTokenFor(uid, a.refresh_token_enc), mydayCalendarId: a.calendar_id as string };
}

const isSystemCalendar = (id: string) => /#(holiday|contacts)@group\.v\.calendar\.google\.com$/.test(id) || id.includes('addressbook#');

export async function listCalendars(uid: string): Promise<GCalendar[]> {
  const { token, mydayCalendarId } = await creds(uid);
  const r = await gcal(token, 'GET', '/users/me/calendarList?minAccessRole=reader&maxResults=250');
  if (r.status >= 300) throw new GoogleError(r.status, r.json?.error?.message ?? 'Não foi possível listar seus calendários.');
  return (r.json.items ?? [])
    .filter((c: any) => c.id !== mydayCalendarId && !isSystemCalendar(c.id))
    .map((c: any) => ({ id: c.id, name: c.summaryOverride || c.summary || c.id, primary: !!c.primary, color: c.backgroundColor ?? null, accessRole: c.accessRole }))
    .sort((a: GCalendar, b: GCalendar) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name));
}

async function fetchEvents(token: string, calendarId: string, timeMin: string, timeMax: string): Promise<any[]> {
  const out: any[] = [];
  let pageToken = '';
  for (let page = 0; page < 3; page++) {
    const qs = new URLSearchParams({ singleEvents: 'true', showDeleted: 'false', maxResults: '500', timeMin, timeMax, ...(pageToken ? { pageToken } : {}) });
    const r = await gcal(token, 'GET', `/calendars/${encodeURIComponent(calendarId)}/events?${qs}`);
    if (r.status >= 300) throw new GoogleError(r.status, r.json?.error?.message ?? 'Falha ao ler eventos.');
    out.push(...(r.json.items ?? []));
    pageToken = r.json.nextPageToken ?? '';
    if (!pageToken || out.length >= MAX_EVENTS) break;
  }
  return out.slice(0, MAX_EVENTS);
}

/* ------------------------------------------------------------------ */
/* Importação                                                          */
/* ------------------------------------------------------------------ */
async function ensureGoogleList(uid: string) {
  const f = await query('SELECT id FROM categories WHERE user_id = $1 AND name = $2 LIMIT 1', [uid, GOOGLE_LIST_NAME]);
  if (f.rows[0]) return f.rows[0].id as string;
  const c = await query(
    `INSERT INTO categories (user_id, name, color, icon, position)
     VALUES ($1, $2, '#4285f4', 'tag', (SELECT coalesce(max(position) + 1, 0) FROM categories WHERE user_id = $1)) RETURNING id`,
    [uid, GOOGLE_LIST_NAME],
  );
  return c.rows[0].id as string;
}

interface Draft {
  title: string; description: string; notes: string; date: string; start: string | null; end: string | null;
  recurrence: Recurrence | null; reminders: number[];
  exceptions: { date: string; deleted?: boolean; newDate?: string; start?: string | null; end?: string | null; override?: boolean }[];
}

function baseDraft(ev: any, tz: string, defaults: number[]): Omit<Draft, 'recurrence' | 'exceptions'> | null {
  const s = localOf(ev.start, tz);
  if (!s) return null;
  let e = localOf(ev.end, tz);
  let end: string | null = null;
  const notesParts: string[] = [];
  if (ev.location) notesParts.push(`📍 ${ev.location}`);
  if (ev.hangoutLink) notesParts.push(`Videochamada: ${ev.hangoutLink}`);
  if (s.time) {
    if (e?.time && e.date === s.date && e.time > s.time) end = e.time;
  } else if (e && ev.end?.date) {
    // evento de dia inteiro com vários dias: guarda o último dia na observação
    const last = addDays(ev.end.date, -1);
    if (last > s.date) notesParts.push(`Evento de vários dias, até ${last.split('-').reverse().join('/')}`);
  }
  e = null;
  return {
    title: String(ev.summary || '(Sem título)').slice(0, 200),
    description: cleanText(ev.description),
    notes: notesParts.join('\n'),
    date: s.date, start: s.time, end,
    reminders: remindersOf(ev, defaults, !!s.time),
  };
}

export async function importFromGoogle(uid: string, calendarIds: string[]): Promise<ImportResult> {
  const { token, mydayCalendarId } = await creds(uid);
  const settings = await getSettings(uid);
  const tz = settings.timezone;
  const today = nowIn(tz).toISODate()!;
  const horizon = addDays(today, WINDOW_DAYS);
  const timeMin = DateTime.fromISO(today, { zone: tz }).toUTC().toISO()!;
  const timeMax = DateTime.fromISO(horizon, { zone: tz }).endOf('day').toUTC().toISO()!;
  const listId = await ensureGoogleList(uid);

  const result: ImportResult = { imported: 0, series: 0, expanded: 0, skippedExisting: 0, skippedOther: 0, calendars: 0 };
  const seen = new Set((await query<{ source_key: string }>('SELECT source_key FROM google_imported WHERE user_id = $1', [uid])).rows.map((r) => r.source_key));

  const save = async (key: string, d: Draft) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const t = await client.query(
        `INSERT INTO tasks (user_id, category_id, title, description, notes, date, start_time, end_time, priority, status, recurrence, reminders, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'low','pending',$9,$10,'google') RETURNING id`,
        [uid, listId, d.title, d.description, d.notes, d.date, d.start, d.start ? d.end : null, d.recurrence ? JSON.stringify(d.recurrence) : null, d.reminders],
      );
      const id = t.rows[0].id as string;
      for (const x of d.exceptions) {
        await client.query(
          `INSERT INTO task_exceptions (task_id, occurrence_date, deleted, new_date, new_start_time, new_end_time, time_overridden)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (task_id, occurrence_date) DO NOTHING`,
          [id, x.date, !!x.deleted, x.newDate ?? null, x.start ?? null, x.end ?? null, !!x.override],
        );
      }
      await client.query('INSERT INTO google_imported (user_id, source_key, task_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [uid, key, id]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  };

  for (const calId of [...new Set(calendarIds)].slice(0, 20)) {
    if (calId === mydayCalendarId) continue;
    result.calendars++;
    const events = (await fetchEvents(token, calId, timeMin, timeMax)).filter((ev) => {
      if (ev.status === 'cancelled' || ev.eventType === 'workingLocation') return false;
      const me = (ev.attendees ?? []).find((a: any) => a.self);
      return me?.responseStatus !== 'declined';
    });

    const bySeries = new Map<string, any[]>();
    const singles: any[] = [];
    for (const ev of events) (ev.recurringEventId ? (bySeries.get(ev.recurringEventId) ?? bySeries.set(ev.recurringEventId, []).get(ev.recurringEventId)!).push(ev) : singles.push(ev));

    for (const ev of singles) {
      const key = `${calId}|${ev.id}`;
      if (seen.has(key)) { result.skippedExisting++; continue; }
      const b = baseDraft(ev, tz, settings.defaultReminders);
      if (!b) { result.skippedOther++; continue; }
      await save(key, { ...b, recurrence: null, exceptions: [] });
      seen.add(key);
      result.imported++;
    }

    for (const [seriesId, instances] of bySeries) {
      const key = `${calId}|series:${seriesId}`;
      if (seen.has(key)) { result.skippedExisting++; continue; }
      const mr = await gcal(token, 'GET', `/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(seriesId)}`);
      const master = mr.status === 200 ? mr.json : null;
      const parsed = master ? parseRecurrence(master.recurrence, tz) : null;
      const b = master ? baseDraft(master, tz, settings.defaultReminders) : null;

      if (parsed && b) {
        // série simples: um lembrete repetido + exceções (ocorrências canceladas ou remarcadas)
        const exceptions = new Map<string, Draft['exceptions'][number]>();
        const present = new Map<string, any>();
        for (const inst of instances) {
          const orig = localOf(inst.originalStartTime ?? inst.start, tz);
          if (orig) present.set(orig.date, inst);
        }
        const expected = expandDates(b.date, parsed.rule, today > b.date ? today : b.date, horizon);
        for (const d of expected) {
          const inst = present.get(d);
          if (!inst) { exceptions.set(d, { date: d, deleted: true }); continue; }
          const s = localOf(inst.start, tz);
          const en = localOf(inst.end, tz);
          if (s && (s.date !== d || s.time !== b.start)) {
            exceptions.set(d, { date: d, newDate: s.date !== d ? s.date : undefined, start: s.time, end: s.time && en?.time && en.date === s.date && en.time > s.time ? en.time : null, override: s.time !== b.start });
          }
        }
        for (const d of parsed.exdates) if (!exceptions.has(d)) exceptions.set(d, { date: d, deleted: true });
        await save(key, { ...b, recurrence: parsed.rule, exceptions: [...exceptions.values()] });
        seen.add(key);
        result.imported++; result.series++;
      } else {
        // regra complexa: importa as ocorrências dos próximos dias como lembretes avulsos
        const limit = addDays(today, EXPAND_DAYS);
        let any = false;
        for (const inst of instances) {
          const ik = `${calId}|${inst.id}`;
          if (seen.has(ik)) { result.skippedExisting++; continue; }
          const d = baseDraft(inst, tz, settings.defaultReminders);
          if (!d || d.date > limit) { result.skippedOther++; continue; }
          await save(ik, { ...d, recurrence: null, exceptions: [] });
          seen.add(ik); any = true;
          result.imported++; result.expanded++;
        }
        if (any) await query('INSERT INTO google_imported (user_id, source_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, key]);
      }
    }
  }
  return result;
}
