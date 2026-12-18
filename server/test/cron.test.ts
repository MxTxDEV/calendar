import { afterAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { pool } from '../src/db/pool.js';

afterAll(() => pool.end());

describe('endpoint do agendador', () => {
  it('fica oculto (404) sem CRON_SECRET configurado', async () => {
    const { config } = await import('../src/config.js');
    config.cronSecret = '';
    const { app } = await import('./helpers.js');
    expect((await request(app).get('/api/cron/tick')).status).toBe(404);
  });

  it('exige a chave e executa uma rodada com ela', async () => {
    const { config } = await import('../src/config.js');
    config.cronSecret = 'segredo-de-teste-123';
    const { app } = await import('./helpers.js');
    expect((await request(app).get('/api/cron/tick')).status).toBe(401);
    expect((await request(app).get('/api/cron/tick?key=errada')).status).toBe(401);
    const bearer = await request(app).get('/api/cron/tick').set('Authorization', 'Bearer segredo-de-teste-123');
    expect(bearer.status).toBe(200);
    expect(bearer.body.ok).toBe(true);
    expect((await request(app).get('/api/cron/tick?key=segredo-de-teste-123')).status).toBe(200);
  });

  it('entre compromissos responde sem consultar o banco, e volta a consultar após uma alteração', async () => {
    const { config } = await import('../src/config.js');
    config.cronSecret = 'segredo-de-teste-123';
    const wake = await import('../src/notifications/wake-plan.js');
    const { app, newUser } = await import('./helpers.js');
    const tick = () => request(app).get('/api/cron/tick?key=segredo-de-teste-123');

    wake.invalidatePlan();
    const first = await tick();
    expect(first.status).toBe(200);
    expect(first.body.skipped).toBeUndefined();
    expect(Date.parse(first.body.nextCheckAt)).toBeLessThanOrEqual(Date.now() + wake.MAX_SLEEP_MINUTES * 60_000);

    // nenhuma consulta ao banco enquanto o plano vale
    const spy = vi.spyOn(pool, 'query');
    const connect = vi.spyOn(pool, 'connect');
    const second = await tick();
    expect(second.body.skipped).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    spy.mockRestore();
    connect.mockRestore();

    // ?force=1 roda completo
    expect((await request(app).get('/api/cron/tick?key=segredo-de-teste-123&force=1')).body.skipped).toBeUndefined();

    // uma alteração feita pelo app apaga o plano
    const u = await newUser();
    await u.agent.post('/api/tasks').send({ title: 'Nova', date: '2030-01-01', reminders: [] });
    expect(wake.getNextCheckAt()).toBeNull();
    expect((await tick()).body.skipped).toBeUndefined();
  });

  it('limita o plano a no máximo MAX_SLEEP_MINUTES', async () => {
    const wake = await import('../src/notifications/wake-plan.js');
    const now = Date.parse('2026-12-18T12:00:00Z');
    expect(wake.setPlan(now, null)).toBe(now + wake.MAX_SLEEP_MINUTES * 60_000);
    expect(wake.setPlan(now, now + 5 * 60_000)).toBe(now + 5 * 60_000);
    expect(wake.setPlan(now, now - 60_000)).toBe(now);
    expect(wake.canSkipTick(now)).toBe(false);
    wake.invalidatePlan();
  });
});
