import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { DateTime } from 'luxon';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { pool, query } from '../src/db/pool.js';
import { parseRecurrence, cleanText, localOf } from '../src/google/import.js';
import { newUser } from './helpers.js';

const TZ = 'America/Sao_Paulo';
const today = DateTime.now().setZone(TZ).startOf('day');
const iso = (dt: DateTime) => dt.toISODate()!;
const at = (dt: DateTime, hhmm: string) => `${iso(dt)}T${hhmm}:00-03:00`;

// próxima segunda-feira, pelo menos 7 dias à frente
const monday = today.plus({ days: ((1 - today.weekday + 7) % 7) + 7 });

let calls: { method: string; path: string; body?: any }[] = [];
let grantScope = '';
let server: http.Server;
const mkItems = () => {
  const items: any[] = [
    { id: 'e-unico', summary: 'Dentista', start: { dateTime: at(today.plus({ days: 3 }), '15:00') }, end: { dateTime: at(today.plus({ days: 3 }), '16:00') }, location: 'Av. Paulista 100', description: 'Levar <b>exames</b><br>e documento', reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] } },
    { id: 'e-diainteiro', summary: 'Feriado da empresa', start: { date: iso(today.plus({ days: 5 })) }, end: { date: iso(today.plus({ days: 7 })) } },
    { id: 'e-recusado', summary: 'Reunião recusada', start: { dateTime: at(today.plus({ days: 4 }), '10:00') }, end: { dateTime: at(today.plus({ days: 4 }), '11:00') }, attendees: [{ self: true, responseStatus: 'declined' }] },
    { id: 'e-cancelado', status: 'cancelled', summary: 'Cancelado', start: { date: iso(today.plus({ days: 4 })) }, end: { date: iso(today.plus({ days: 5 })) } },
    { id: 'e-utc', summary: 'Call em UTC', start: { dateTime: `${iso(today.plus({ days: 6 }))}T13:00:00Z` }, end: { dateTime: `${iso(today.plus({ days: 6 }))}T14:00:00Z` } },
  ];
  // série semanal: segundas e quartas, 53 semanas; remove uma quarta (cancelada) e remarca uma segunda
  for (let w = 0; w <= 53; w++) {
    for (const off of [0, 2]) {
      const d = monday.plus({ weeks: w, days: off });
      const id = `serie_${iso(d).replace(/-/g, '')}`;
      if (w === 1 && off === 2) continue; // cancelada
      const moved = w === 1 && off === 0;
      items.push({
        id, recurringEventId: 'serie', summary: 'Academia',
        originalStartTime: { dateTime: at(d, '18:00') },
        start: { dateTime: moved ? at(d.plus({ days: 1 }), '11:00') : at(d, '18:00') },
        end: { dateTime: moved ? at(d.plus({ days: 1 }), '12:00') : at(d, '19:00') },
      });
    }
  }
  // série complexa (1ª segunda do mês): vira ocorrências avulsas
  for (const w of [1, 5, 9, 30]) {
    const d = monday.plus({ weeks: w });
    items.push({ id: `mensal_${w}`, recurringEventId: 'complexa', summary: 'Reunião mensal', originalStartTime: { dateTime: at(d, '09:00') }, start: { dateTime: at(d, '09:00') }, end: { dateTime: at(d, '10:00') } });
  }
  return items;
};
const masters: Record<string, any> = {
  serie: { id: 'serie', summary: 'Academia', start: { dateTime: at(monday, '18:00'), timeZone: TZ }, end: { dateTime: at(monday, '19:00'), timeZone: TZ }, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,WE'] },
  complexa: { id: 'complexa', summary: 'Reunião mensal', start: { dateTime: at(monday, '09:00'), timeZone: TZ }, end: { dateTime: at(monday, '10:00'), timeZone: TZ }, recurrence: ['RRULE:FREQ=MONTHLY;BYDAY=1MO'] },
};

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString();
      const url = new URL(req.url!, 'http://x');
      const path = decodeURIComponent(url.pathname);
      const send = (s: number, b: unknown = {}) => { res.statusCode = s; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(b)); };
      if (path === '/token') {
        const f = new URLSearchParams(raw);
        return send(200, { access_token: 'at-123', refresh_token: f.get('grant_type') === 'authorization_code' ? 'rt-abc' : undefined, scope: grantScope, id_token: `x.${Buffer.from(JSON.stringify({ email: 'joao@gmail.com' })).toString('base64url')}.y`, expires_in: 3600 });
      }
      if (path === '/revoke') return send(200);
      calls.push({ method: req.method!, path: path + url.search, body: raw ? JSON.parse(raw) : undefined });
      if (path === '/calendars' && req.method === 'POST') return send(200, { id: 'meu-cal-myday' });
      if (path === '/users/me/calendarList') {
        return send(200, { items: [
          { id: 'joao@gmail.com', summary: 'João', primary: true, accessRole: 'owner', backgroundColor: '#039be5' },
          { id: 'trabalho@group.calendar.google.com', summary: 'Trabalho', accessRole: 'writer' },
          { id: 'pt.brazilian#holiday@group.v.calendar.google.com', summary: 'Feriados no Brasil', accessRole: 'reader' },
          { id: 'meu-cal-myday', summary: 'MyDay', accessRole: 'owner' },
        ] });
      }
      let m = path.match(/^\/calendars\/([^/]+)\/events$/);
      if (m && req.method === 'GET') return send(200, { items: m[1] === 'joao@gmail.com' ? mkItems() : [] });
      m = path.match(/^\/calendars\/([^/]+)\/events\/([^/]+)$/);
      if (m && req.method === 'GET') return masters[m[2]] ? send(200, masters[m[2]]) : send(404);
      if (/^\/calendars\/[^/]+$/.test(path) && req.method === 'GET') return send(200, { id: path.split('/')[2] });
      if (/\/events/.test(path) && ['POST', 'PUT'].includes(req.method!)) return send(200, {});
      send(404);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.GOOGLE_TOKEN_URL = `${base}/token`;
  process.env.GOOGLE_REVOKE_URL = `${base}/revoke`;
  process.env.GOOGLE_API_BASE = base;
  config.google.clientId = 'client-id-teste.apps.googleusercontent.com';
  config.google.clientSecret = 'segredo-teste';
});
afterAll(async () => { server.close(); await pool.end(); });

async function connect(agent: any, scope: string) {
  grantScope = scope;
  const c = await agent.post('/api/google/connect').send({});
  expect(new URL(c.body.url).searchParams.get('scope')).toContain('calendar.readonly');
  return agent.get(`/api/google/callback?code=abc&state=${encodeURIComponent(new URL(c.body.url).searchParams.get('state')!)}`);
}
const FULL = 'openid email https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.readonly';
const ONLY_APP = 'openid email https://www.googleapis.com/auth/calendar.app.created';

describe('conversões', () => {
  it('RRULE simples e EXDATE', () => {
    expect(parseRecurrence(['RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=10'], TZ)?.rule).toEqual({ freq: 'weekly', interval: 2, byWeekday: [1, 3], until: null, count: 10 });
    expect(parseRecurrence(['RRULE:FREQ=MONTHLY;BYMONTHDAY=5;UNTIL=20271231'], TZ)?.rule).toMatchObject({ freq: 'monthly', until: '2027-12-31' });
    expect(parseRecurrence(['RRULE:FREQ=DAILY;UNTIL=20270105T020000Z'], TZ)?.rule.until).toBe('2027-01-04'); // 23h do dia 04 em São Paulo
    const r = parseRecurrence(['RRULE:FREQ=DAILY', 'EXDATE;TZID=America/Sao_Paulo:20261209T180000,20261211T180000', 'EXDATE;VALUE=DATE:20261215'], TZ)!;
    expect(r.exdates).toEqual(['2026-12-09', '2026-12-11', '2026-12-15']);
  });
  it('regras não suportadas viram null', () => {
    expect(parseRecurrence(['RRULE:FREQ=MONTHLY;BYDAY=1MO'], TZ)).toBeNull();
    expect(parseRecurrence(['RRULE:FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1'], TZ)).toBeNull();
    expect(parseRecurrence(['RRULE:FREQ=WEEKLY;BYDAY=1MO'], TZ)).toBeNull();
    expect(parseRecurrence(undefined, TZ)).toBeNull();
  });
  it('fuso horário e texto', () => {
    expect(localOf({ dateTime: '2026-12-10T13:00:00Z' }, TZ)).toEqual({ date: '2026-12-10', time: '10:00' });
    expect(localOf({ dateTime: '2026-12-10T01:00:00Z' }, TZ)).toEqual({ date: '2026-12-09', time: '22:00' });
    expect(localOf({ date: '2026-12-10' }, TZ)).toEqual({ date: '2026-12-10', time: null });
    expect(cleanText('Levar <b>exames</b><br>e&nbsp;documento &amp; mais')).toBe('Levar exames\ne documento & mais');
  });
});

describe('importação do Google Calendar', () => {
  it('sem a permissão de leitura, importar é bloqueado com orientação', async () => {
    const { agent } = await newUser();
    expect((await connect(agent, ONLY_APP)).headers.location).toBe('/configuracoes?google=ok');
    expect((await agent.get('/api/google/status')).body.account.canImport).toBe(false);
    const r = await agent.get('/api/google/calendars');
    expect(r.status).toBe(403);
    expect(r.body.error).toContain('Autorizar leitura');
  });

  it('lista só calendários úteis e importa eventos, séries, exceções e deduplica', async () => {
    const { agent, user } = await newUser();
    await connect(agent, FULL);
    expect((await agent.get('/api/google/status')).body.account.canImport).toBe(true);

    const cals = (await agent.get('/api/google/calendars')).body.calendars;
    expect(cals.map((c: any) => c.name)).toEqual(['João', 'Trabalho']); // sem feriados e sem o próprio MyDay
    expect(cals[0].primary).toBe(true);

    calls = [];
    const imp = await agent.post('/api/google/import').send({ calendarIds: ['joao@gmail.com'] });
    expect(imp.status).toBe(200);
    // únicos: dentista, dia inteiro, UTC = 3; série simples = 1; série complexa: só as 3 ocorrências dentro de 90 dias
    expect(imp.body.result).toMatchObject({ imported: 3 + 1 + 3, series: 1, expanded: 3, skippedExisting: 0 });

    const tasks = (await query(`SELECT t.*, c.name AS cat FROM tasks t JOIN categories c ON c.id = t.category_id WHERE t.user_id = $1`, [user.id])).rows;
    expect(tasks.every((t: any) => t.source === 'google' && t.cat === 'Google Calendar')).toBe(true);
    const by = (title: string) => tasks.filter((t: any) => t.title === title);

    const dentista = by('Dentista')[0];
    expect(dentista).toMatchObject({ date: iso(today.plus({ days: 3 })), start_time: '15:00:00', end_time: '16:00:00', priority: 'low' });
    expect(dentista.notes).toContain('Av. Paulista 100');
    expect(dentista.description).toBe('Levar exames\ne documento');
    expect(dentista.reminders).toEqual([0, 30]);

    const feriado = by('Feriado da empresa')[0];
    expect(feriado.start_time).toBeNull();
    expect(feriado.notes).toContain('vários dias');
    expect(by('Call em UTC')[0]).toMatchObject({ start_time: '10:00:00' });
    expect(by('Reunião recusada')).toHaveLength(0);
    expect(by('Cancelado')).toHaveLength(0);
    expect(by('Reunião mensal')).toHaveLength(3);

    // série: um lembrete repetido, com a quarta cancelada e a segunda remarcada
    const serie = by('Academia');
    expect(serie).toHaveLength(1);
    expect(serie[0].recurrence).toMatchObject({ freq: 'weekly', byWeekday: [1, 3] });
    expect(serie[0].date).toBe(iso(monday));
    const ex = (await query('SELECT * FROM task_exceptions WHERE task_id = $1 ORDER BY occurrence_date', [serie[0].id])).rows;
    expect(ex).toHaveLength(2);
    expect(ex.find((e: any) => e.deleted)?.occurrence_date).toBe(iso(monday.plus({ weeks: 1, days: 2 })));
    const moved = ex.find((e: any) => !e.deleted);
    expect(moved).toMatchObject({ occurrence_date: iso(monday.plus({ weeks: 1 })), new_date: iso(monday.plus({ weeks: 1, days: 1 })), time_overridden: true, new_start_time: '11:00:00' });

    // aparece nas listas do app
    const occ = (await agent.get(`/api/occurrences?from=${iso(monday)}&to=${iso(monday.plus({ days: 20 }))}`)).body.occurrences.filter((o: any) => o.title === 'Academia').map((o: any) => `${o.date} ${o.startTime}`);
    expect(occ).toContain(`${iso(monday)} 18:00`);
    expect(occ).toContain(`${iso(monday.plus({ days: 8 }))} 11:00`); // remarcada
    expect(occ).not.toContain(`${iso(monday.plus({ days: 9 }))} 18:00`); // cancelada

    // importar de novo não duplica
    const again = await agent.post('/api/google/import').send({ calendarIds: ['joao@gmail.com'] });
    expect(again.body.result.imported).toBe(0);
    expect(again.body.result.skippedExisting).toBeGreaterThan(0);
    expect((await query('SELECT count(*)::int AS n FROM tasks WHERE user_id = $1', [user.id])).rows[0].n).toBe(tasks.length);

    // os importados NÃO são reenviados ao calendário MyDay no Google
    await agent.post('/api/google/sync').send({});
    expect(calls.filter((c) => c.method === 'POST' && /\/events$/.test(c.path))).toHaveLength(0);
  });

  it('validação: exige ao menos um calendário', async () => {
    const { agent } = await newUser();
    await connect(agent, FULL);
    expect((await agent.post('/api/google/import').send({ calendarIds: [] })).status).toBe(400);
  });
});
