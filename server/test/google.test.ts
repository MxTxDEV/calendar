import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { pool, query } from '../src/db/pool.js';
import { rrule } from '../src/google/events.js';
import { newUser } from './helpers.js';

/** Google de mentirinha: OAuth + Calendar API, guardando o que recebe. */
const events = new Map<string, any>();
const calls: { method: string; path: string; body?: any }[] = [];
let server: http.Server;
const alive = new Set<string>();
let calSeq = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString();
      const url = new URL(req.url!, 'http://x');
      const path = url.pathname;
      const send = (status: number, body: unknown = {}) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
      if (path === '/token') {
        const f = new URLSearchParams(raw);
        calls.push({ method: 'POST', path, body: Object.fromEntries(f) });
        if (f.get('refresh_token') === 'revogado') return send(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
        const idToken = `x.${Buffer.from(JSON.stringify({ email: 'joao@gmail.com' })).toString('base64url')}.y`;
        return send(200, { access_token: 'at-123', refresh_token: f.get('grant_type') === 'authorization_code' ? 'rt-abc' : undefined, id_token: idToken, expires_in: 3600 });
      }
      if (path === '/revoke') { calls.push({ method: 'POST', path }); return send(200); }
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: req.method!, path, body });
      if (req.headers.authorization !== 'Bearer at-123') return send(401, { error: { message: 'bad token' } });
      if (path === '/calendars' && req.method === 'POST') { const id = `cal-${++calSeq}`; alive.add(id); return send(200, { id }); }
      const cal = path.match(/^\/calendars\/([^/]+)$/);
      if (cal) {
        const cid = decodeURIComponent(cal[1]);
        if (req.method === 'GET') return alive.has(cid) ? send(200, { id: cid }) : send(404, { error: { message: 'Not Found' } });
        if (req.method === 'DELETE') { alive.delete(cid); return send(204); }
      }
      const ev = path.match(/^\/calendars\/[^/]+\/events(?:\/([^/]+))?$/);
      if (ev) {
        if (req.method === 'POST') {
          if (events.has(body.id)) return send(409, { error: { message: 'exists' } });
          events.set(body.id, body); return send(200, body);
        }
        const id = ev[1];
        if (req.method === 'PUT') { if (!events.has(id)) return send(404, { error: { message: 'nf' } }); events.set(id, { ...body, id }); return send(200, body); }
        if (req.method === 'DELETE') { if (!events.has(id)) return send(410); events.delete(id); return send(204); }
      }
      send(404, { error: { message: 'rota desconhecida ' + path } });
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

const until = async (fn: () => boolean | Promise<boolean>, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return; await new Promise((r) => setTimeout(r, 40)); }
  throw new Error('condição não atingida a tempo');
};
const summaries = () => [...events.values()].map((e) => e.summary).sort();

async function connect(agent: any) {
  const c = await agent.post('/api/google/connect').send({});
  expect(c.status).toBe(200);
  const url = new URL(c.body.url);
  expect(url.searchParams.get('scope')).toContain('calendar.app.created');
  expect(url.searchParams.get('access_type')).toBe('offline');
  const cb = await agent.get(`/api/google/callback?code=abc&state=${encodeURIComponent(url.searchParams.get('state')!)}`);
  return cb;
}

describe('rrule', () => {
  it('converte as regras do MyDay', () => {
    expect(rrule({ freq: 'daily', interval: 1, byWeekday: undefined, until: null, count: null }, '2026-12-01', true, 'America/Sao_Paulo')).toBe('RRULE:FREQ=DAILY');
    expect(rrule({ freq: 'weekly', interval: 2, byWeekday: [1, 3], until: null, count: 5 }, '2026-12-01', true, 'America/Sao_Paulo')).toBe('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5');
    expect(rrule({ freq: 'monthly', interval: 1, byWeekday: undefined, until: '2027-01-10', count: null }, '2026-12-05', false, 'America/Sao_Paulo')).toBe('RRULE:FREQ=MONTHLY;BYMONTHDAY=5;UNTIL=20270110');
    expect(rrule({ freq: 'daily', interval: 1, byWeekday: undefined, until: '2027-01-10', count: null }, '2026-12-05', true, 'America/Sao_Paulo')).toBe('RRULE:FREQ=DAILY;UNTIL=20270111T025959Z');
  });
});

describe('Google Calendar', () => {
  it('conecta, cria calendário MyDay e sincroniza criação, edição, conclusão e exclusão', async () => {
    const { agent, user } = await newUser();
    expect((await agent.get('/api/google/status')).body).toMatchObject({ configured: true, connected: false });

    const cb = await connect(agent);
    expect(cb.status).toBe(302);
    expect(cb.headers.location).toBe('/configuracoes?google=ok');
    expect(calls.find((c) => c.path === '/calendars' && c.method === 'POST')?.body).toMatchObject({ summary: 'MyDay', timeZone: 'America/Sao_Paulo' });
    const st = (await agent.get('/api/google/status')).body;
    expect(st).toMatchObject({ connected: true, account: { email: 'joao@gmail.com', status: 'ok', syncAllDay: true } });

    // o token fica criptografado
    const row = (await query('SELECT refresh_token_enc FROM google_accounts WHERE user_id = $1', [user.id])).rows[0];
    expect(row.refresh_token_enc).not.toContain('rt-abc');

    // criar -> evento com cor de urgência, fuso e sem avisos do Google
    const t = (await agent.post('/api/tasks').send({ title: 'Reunião com fornecedor', date: '2026-12-10', startTime: '15:00', endTime: '16:30', priority: 'urgent', description: 'Levar proposta', reminders: [0, 15] })).body.task;
    await until(() => events.size === 1);
    const ev = [...events.values()][0];
    expect(ev).toMatchObject({
      summary: 'Reunião com fornecedor', colorId: '11',
      start: { dateTime: '2026-12-10T15:00:00', timeZone: 'America/Sao_Paulo' }, end: { dateTime: '2026-12-10T16:30:00', timeZone: 'America/Sao_Paulo' },
      reminders: { useDefault: false, overrides: [] },
    });
    expect(ev.description).toContain('Levar proposta');
    expect(ev.description).toContain('Urgência 3 (Urgente)');

    // editar -> PUT no mesmo evento (sem duplicar)
    await agent.patch(`/api/tasks/${t.id}`).send({ title: 'Reunião (remarcada)', startTime: '17:00', endTime: '18:00' });
    await until(() => [...events.values()][0]?.summary === 'Reunião (remarcada)');
    expect(events.size).toBe(1);
    expect([...events.values()][0].start.dateTime).toBe('2026-12-10T17:00:00');

    // concluir -> marcado com ✓ e cinza
    await agent.post(`/api/tasks/${t.id}/status`).send({ status: 'done' });
    await until(() => [...events.values()][0]?.summary === '✓ Reunião (remarcada)');
    expect([...events.values()][0].colorId).toBe('8');

    // sincronizar de novo não envia nada (nada mudou)
    const before = calls.length;
    const r = await agent.post('/api/google/sync').send({});
    expect(r.body.result).toMatchObject({ created: 0, updated: 0, deleted: 0 });
    expect(calls.slice(before).filter((c) => c.path.includes('/events'))).toHaveLength(0);

    // excluir -> remove do Google
    await agent.delete(`/api/tasks/${t.id}`);
    await until(() => events.size === 0);

    // desconectar apagando o calendário
    const d = await agent.post('/api/google/disconnect').send({ deleteCalendar: true });
    expect(d.status).toBe(200);
    expect(calls.some((c) => c.method === 'DELETE' && /^\/calendars\/cal-\d+$/.test(c.path))).toBe(true);
    expect(calls.some((c) => c.path === '/revoke')).toBe(true);
    expect((await agent.get('/api/google/status')).body.connected).toBe(false);
    expect((await query('SELECT count(*)::int AS n FROM google_event_map WHERE user_id = $1', [user.id])).rows[0].n).toBe(0);
  });

  it('recorrência vira RRULE, exclusões viram EXDATE e ocorrências remarcadas viram eventos avulsos', async () => {
    events.clear();
    const { agent } = await newUser();
    await connect(agent);
    const t = (await agent.post('/api/tasks').send({ title: 'Academia', date: '2026-12-07', startTime: '18:00', recurrence: { freq: 'weekly', byWeekday: [1, 3, 5] } })).body.task;
    await until(() => events.size === 1);
    expect([...events.values()][0].recurrence).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR']);

    await agent.delete(`/api/tasks/${t.taskId}?scope=this&occurrenceDate=2026-12-09`);
    await until(() => ([...events.values()][0].recurrence ?? []).length === 2);
    expect([...events.values()][0].recurrence[1]).toBe('EXDATE;TZID=America/Sao_Paulo:20261209T180000');

    await agent.post(`/api/tasks/${t.taskId}/reschedule`).send({ occurrenceDate: '2026-12-11', date: '2026-12-12', startTime: '09:00' });
    await until(() => events.size === 2);
    const single = [...events.values()].find((e) => !e.recurrence)!;
    expect(single.start.dateTime).toBe('2026-12-12T09:00:00');
    expect([...events.values()].find((e) => e.recurrence)!.recurrence[1]).toContain('20261209T180000,20261211T180000');
  });

  it('tarefas sem horário viram eventos de dia inteiro e podem ser desligadas', async () => {
    events.clear();
    const { agent } = await newUser();
    await connect(agent);
    await agent.post('/api/tasks').send({ title: 'Pagar boleto', date: '2026-12-15' });
    await until(() => events.size === 1);
    expect([...events.values()][0]).toMatchObject({ start: { date: '2026-12-15' }, end: { date: '2026-12-16' } });
    await agent.patch('/api/google/settings').send({ syncAllDay: false });
    await until(() => events.size === 0);
    await agent.patch('/api/google/settings').send({ syncAllDay: true });
    await until(() => events.size === 1);
  });

  it('recria o calendário se o usuário o apagou no Google', async () => {
    events.clear();
    const { agent, user } = await newUser();
    await connect(agent);
    await agent.post('/api/tasks').send({ title: 'A', date: '2026-12-20', startTime: '10:00' });
    await until(() => events.size === 1);
    const oldCal = (await query('SELECT calendar_id FROM google_accounts WHERE user_id = $1', [user.id])).rows[0].calendar_id;
    alive.delete(oldCal); events.clear(); // usuário apagou o calendário no Google
    const before = calls.filter((c) => c.path === '/calendars' && c.method === 'POST').length;
    await agent.post('/api/tasks').send({ title: 'B', date: '2026-12-21', startTime: '10:00' });
    await until(() => events.size === 2);
    expect((await query('SELECT calendar_id FROM google_accounts WHERE user_id = $1', [user.id])).rows[0].calendar_id).not.toBe(oldCal);
    expect(calls.filter((c) => c.path === '/calendars' && c.method === 'POST').length).toBe(before + 1);
  });

  it('autorização revogada marca a conta para reconectar', async () => {
    const { agent, user } = await newUser();
    await connect(agent);
    const { encrypt } = await import('../src/lib/crypto.js');
    await query('UPDATE google_accounts SET refresh_token_enc = $2 WHERE user_id = $1', [user.id, encrypt('revogado')]);
    const { forgetToken } = await import('../src/google/client.js');
    forgetToken(user.id);
    await agent.post('/api/tasks').send({ title: 'X', date: '2026-12-22', startTime: '10:00' });
    await until(async () => (await agent.get('/api/google/status')).body.account?.status === 'needs_reauth');
    expect((await agent.get('/api/google/status')).body.account.lastError).toContain('invalid_grant');
  });

  it('segurança: state inválido, sem credenciais e isolamento', async () => {
    const { agent } = await newUser();
    const bad = await agent.get('/api/google/callback?code=abc&state=forjado');
    expect(bad.headers.location).toContain('google=erro');
    const other = await newUser();
    // o dono é a conta mais antiga; as demais não configuram credenciais
    expect((await other.agent.post('/api/google/credentials').send({ clientId: 'x'.repeat(20), clientSecret: 'y'.repeat(20) })).status).toBe(403);
    expect((await (await import('supertest')).default((await import('./helpers.js')).app).post('/api/google/connect').send({})).status).toBe(401);
  });
});

describe('autorização incompleta', () => {
  it('avisa quando o usuário desmarca a permissão do calendário', async () => {
    const { agent } = await newUser();
    const orig = process.env.GOOGLE_TOKEN_URL;
    // servidor de token que devolve um escopo sem calendário
    const tokenOnly = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ access_token: 'at-123', refresh_token: 'rt', scope: 'openid email', expires_in: 3600 }));
    });
    await new Promise<void>((r) => tokenOnly.listen(0, '127.0.0.1', r));
    process.env.GOOGLE_TOKEN_URL = `http://127.0.0.1:${(tokenOnly.address() as AddressInfo).port}/token`;
    try {
      const c = await agent.post('/api/google/connect').send({});
      const state = new URL(c.body.url).searchParams.get('state')!;
      const cb = await agent.get(`/api/google/callback?code=abc&state=${encodeURIComponent(state)}`);
      expect(decodeURIComponent(cb.headers.location)).toContain('Você não marcou a permissão do Google Calendar');
      expect((await agent.get('/api/google/status')).body.connected).toBe(false);
    } finally {
      process.env.GOOGLE_TOKEN_URL = orig;
      tokenOnly.close();
    }
  });
});
