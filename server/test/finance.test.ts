import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pool } from '../src/db/pool.js';
import { forecast, summarize, type FinSystem } from '../src/lib/finance.js';
import { app, newUser } from './helpers.js';

afterAll(() => pool.end());

const sys = (o: Partial<FinSystem>): FinSystem => ({ status: 'active', monthly_value: 0, setup_value: 0, setup_date: null, monthly_cost: 0, billing_start: null, ...o });

describe('cálculos financeiros', () => {
  it('faturamento mensal, anual e ticket médio (100 + 70 + 500)', () => {
    const s = summarize([sys({ monthly_value: 100 }), sys({ monthly_value: 70 }), sys({ monthly_value: 500 })], '2026-12-04');
    expect(s).toMatchObject({ mrr: 670, annual: 8040, activeSystems: 3, averageTicket: 223.33, profit: 670 });
    expect(s.forecast).toHaveLength(12);
    expect(s.forecast[0]).toMatchObject({ month: '2026-12', recurring: 670, total: 670 });
    expect(s.forecastTotal).toBe(8040);
  });

  it('só "No ar" gera receita; em desenvolvimento entra com data de início; propostas só se ligado', () => {
    const list = [
      sys({ monthly_value: 100 }),
      sys({ status: 'building', monthly_value: 300, billing_start: '2027-02-10' }),
      sys({ status: 'building', monthly_value: 999 }), // sem data: não entra na previsão
      sys({ status: 'lead', monthly_value: 200 }),
      sys({ status: 'paused', monthly_value: 50 }),
      sys({ status: 'cancelled', monthly_value: 80 }),
    ];
    const f = forecast(list, '2026-12-04', 4, false).map((m) => m.recurring);
    expect(f).toEqual([100, 100, 400, 400]); // dez, jan, fev (+300), mar
    const withLeads = forecast(list, '2026-12-04', 3, true).map((m) => m.recurring);
    expect(withLeads).toEqual([100, 300, 600]); // proposta entra a partir do mês seguinte
    const s = summarize(list, '2026-12-04');
    expect(s).toMatchObject({ mrr: 100, building: 1299, leads: 200, byStatus: { active: 1, building: 2, lead: 1, paused: 1, cancelled: 1 } });
  });

  it('implantação (valor único) entra no mês do recebimento e custos geram lucro', () => {
    const f = forecast([sys({ monthly_value: 500, monthly_cost: 80, setup_value: 1200, setup_date: '2027-01-15' })], '2026-12-04', 3, false);
    expect(f[0]).toMatchObject({ recurring: 500, setup: 0, cost: 80, net: 420 });
    expect(f[1]).toMatchObject({ setup: 1200, total: 1700, net: 1620 });
    expect(f[2].setup).toBe(0);
  });

  it('sem sistemas tudo é zero', () => {
    expect(summarize([], '2026-12-04')).toMatchObject({ mrr: 0, annual: 0, averageTicket: 0, forecastTotal: 0 });
  });
});

describe('clientes e sistemas (API)', () => {
  it('cliente só com nome; sistema sem cliente; resumo de faturamento', async () => {
    const { agent } = await newUser();
    const c = await agent.post('/api/clients').send({ name: 'Padaria do Zé' });
    expect(c.status).toBe(201);
    expect(c.body.client).toMatchObject({ name: 'Padaria do Zé', phone: null, mrr: 0, systemsCount: 0 });
    expect((await agent.post('/api/clients').send({ name: '   ' })).status).toBe(400);

    const full = await agent.post('/api/clients').send({ name: 'Maria', phone: '(11) 99999-0000', email: 'maria@ex.com', company: 'Loja M', notes: 'indicação' });
    expect(full.body.client).toMatchObject({ phone: '(11) 99999-0000', company: 'Loja M' });

    const a = await agent.post('/api/systems').send({ name: 'Sistema de pedidos', clientId: c.body.client.id, monthlyValue: 100 });
    const b = await agent.post('/api/systems').send({ name: 'Site', clientId: full.body.client.id, monthlyValue: 70, setupValue: 500, status: 'active' });
    const solo = await agent.post('/api/systems').send({ name: 'Landing page', monthlyValue: 500 }); // sem cliente
    expect([a.status, b.status, solo.status]).toEqual([201, 201, 201]);
    expect(solo.body.system).toMatchObject({ clientId: null, clientName: null, status: 'active', monthlyValue: 500 });

    const s = (await agent.get('/api/finance/summary')).body;
    expect(s).toMatchObject({ mrr: 670, annual: 8040, activeSystems: 3, clientsTotal: 2, clientsActive: 2 });

    const list = (await agent.get('/api/clients')).body.clients;
    expect(list.find((x: any) => x.name === 'Padaria do Zé')).toMatchObject({ mrr: 100, systemsCount: 1, activeSystems: 1 });

    // mudar andamento
    await agent.patch(`/api/systems/${a.body.system.id}`).send({ status: 'paused' });
    expect((await agent.get('/api/finance/summary')).body.mrr).toBe(570);
    // valores inválidos
    expect((await agent.post('/api/systems').send({ name: 'x', monthlyValue: -5 })).status).toBe(400);
    expect((await agent.post('/api/systems').send({ name: 'x', status: 'inventado' })).status).toBe(400);
  });

  it('pós-venda cria lembretes ligados ao cliente na agenda', async () => {
    const { agent } = await newUser();
    const c = (await agent.post('/api/clients').send({ name: 'João Silva' })).body.client;
    const sys = (await agent.post('/api/systems').send({ name: 'ERP', clientId: c.id, monthlyValue: 300 })).body.system;
    const r = await agent.post(`/api/clients/${c.id}/followups`).send({ items: [{ days: 7 }, { days: 30, text: 'Renovação do contrato' }], systemId: sys.id });
    expect(r.status).toBe(201);
    const [f7, f30] = r.body.followups;
    expect(f7.title).toBe('Pós-venda — João Silva: Ver como o sistema está funcionando (ERP)');
    expect(f30.title).toBe('Pós-venda — João Silva: Renovação do contrato (ERP)');
    expect(f7).toMatchObject({ clientId: c.id, reminders: [0], allDay: true });
    expect(f30.date > f7.date).toBe(true);

    const detail = (await agent.get(`/api/clients/${c.id}`)).body;
    expect(detail.systems).toHaveLength(1);
    expect(detail.followups).toHaveLength(2);
    expect(detail.client.nextFollowup).toBe(f7.date);

    // aparecem na agenda
    const occ = (await agent.get(`/api/occurrences?from=${f7.date}&to=${f30.date}`)).body.occurrences;
    expect(occ.map((o: any) => o.title)).toContain(f7.title);
    // criam a lista "Pós-venda"
    expect((await agent.get('/api/categories')).body.categories.map((x: any) => x.name)).toContain('Pós-venda');
    expect((await agent.post(`/api/clients/${c.id}/followups`).send({ items: [] })).status).toBe(400);
  });

  it('apagar cliente remove os sistemas e mantém os lembretes sem vínculo', async () => {
    const { agent } = await newUser();
    const c = (await agent.post('/api/clients').send({ name: 'Temporário' })).body.client;
    await agent.post('/api/systems').send({ name: 'S', clientId: c.id, monthlyValue: 90 });
    const f = (await agent.post(`/api/clients/${c.id}/followups`).send({ items: [{ days: 2 }] })).body.followups[0];
    expect((await agent.delete(`/api/clients/${c.id}`)).status).toBe(200);
    expect((await agent.get('/api/finance/summary')).body.mrr).toBe(0);
    expect((await agent.get(`/api/tasks/${f.id}`)).body.task.clientId).toBeNull();
    expect((await agent.get(`/api/clients/${c.id}`)).status).toBe(404);
  });

  it('isolamento entre usuários e validação de vínculo', async () => {
    const a = await newUser();
    const b = await newUser();
    const c = (await a.agent.post('/api/clients').send({ name: 'Privado' })).body.client;
    const s = (await a.agent.post('/api/systems').send({ name: 'Sec', clientId: c.id, monthlyValue: 10 })).body.system;
    expect((await b.agent.get(`/api/clients/${c.id}`)).status).toBe(404);
    expect((await b.agent.patch(`/api/clients/${c.id}`).send({ name: 'x' })).status).toBe(404);
    expect((await b.agent.delete(`/api/systems/${s.id}`)).status).toBe(404);
    expect((await b.agent.post('/api/systems').send({ name: 'x', clientId: c.id })).status).toBe(400);
    expect((await b.agent.get('/api/finance/summary')).body.mrr).toBe(0);
    expect((await request(app).get('/api/clients')).status).toBe(401);
  });
});

describe('fluxos (quadro)', () => {
  const data = {
    nodes: [
      { id: 'a', type: 'anuncio', x: 0, y: 0, label: 'Anúncio' },
      { id: 'b', type: 'pagina-vendas', x: 220, y: 0, label: 'Página de vendas' },
      { id: 'c', type: 'dinheiro', x: 440, y: 0, label: 'Venda R$ 500' },
    ],
    edges: [
      { id: 'e1', from: { node: 'a', side: 'right' }, to: { node: 'b', side: 'left' }, label: '' },
      { id: 'e2', from: { node: 'b', side: 'right' }, to: { node: 'c', side: 'left' }, label: 'compra' },
      { id: 'e3', from: { node: 'c', side: 'right' }, to: { node: 'ghost', side: 'left' }, label: '' },
    ],
    view: { x: 10, y: 20, zoom: 0.8 },
  };

  it('cria, lista, salva automaticamente, duplica e apaga', async () => {
    const { agent } = await newUser();
    const w = await agent.post('/api/workflows').send({ name: 'Do anúncio ao lucro', data });
    expect(w.status).toBe(201);
    // seta para bloco inexistente é descartada
    expect(w.body.workflow.data.edges).toHaveLength(2);
    expect((await agent.post('/api/workflows').send({ name: '' })).status).toBe(400);

    const list = (await agent.get('/api/workflows')).body.workflows;
    expect(list[0]).toMatchObject({ name: 'Do anúncio ao lucro', nodeCount: 3 });

    const id = w.body.workflow.id;
    const saved = await agent.put(`/api/workflows/${id}`).send({ data: { ...data, nodes: data.nodes.slice(0, 2), view: { x: 0, y: 0, zoom: 1.5 } } });
    expect(saved.status).toBe(200);
    const got = (await agent.get(`/api/workflows/${id}`)).body.workflow;
    expect(got.data.nodes).toHaveLength(2);
    expect(got.data.edges).toHaveLength(1); // a seta para "c" some junto com o bloco
    expect(got.data.view.zoom).toBe(1.5);

    await agent.put(`/api/workflows/${id}`).send({ name: 'Renomeado' });
    expect((await agent.get(`/api/workflows/${id}`)).body.workflow.name).toBe('Renomeado');
    expect((await agent.put(`/api/workflows/${id}`).send({ data: { nodes: [{ id: 'x', type: 't', x: 1e9, y: 0 }], edges: [] } })).status).toBe(400);

    const dup = await agent.post(`/api/workflows/${id}/duplicate`).send({});
    expect(dup.body.workflow.name).toBe('Renomeado (cópia)');
    expect((await agent.delete(`/api/workflows/${id}`)).status).toBe(200);
    expect((await agent.get(`/api/workflows/${id}`)).status).toBe(404);
  });

  it('transforma o passo a passo em tarefas (com rotina recorrente) e acompanha o progresso', async () => {
    const { agent } = await newUser();
    const node = (id: string, step: object) => ({ id, type: 'phone', x: 0, y: 0, label: id, step });
    const w = await agent.post('/api/workflows').send({ name: 'Venda', data: { nodes: [node('a', { days: 0 }), node('b', { days: 2, list: 'x\ny' })], edges: [], view: { x: 0, y: 0, zoom: 1 }, fx: { edges: true } } });
    expect(w.status).toBe(201);
    expect(w.body.workflow.data.nodes[0].step).toMatchObject({ days: 0 });
    const id = w.body.workflow.id;
    expect((await agent.post(`/api/workflows/${id}/schedule`).send({ items: [] })).status).toBe(400);

    const items = [
      { nodeId: 'a', title: 'Ligar para o cliente', date: '2031-03-03', time: '09:00', level: 3, notes: 'roteiro', checklist: ['Apresentar', 'Perguntar dor'] },
      { nodeId: 'b', title: 'Academia', date: '2031-03-04', time: '18:00', level: 1, recurrence: { freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] } },
    ];
    const r = await agent.post(`/api/workflows/${id}/schedule`).send({ items });
    expect(r.status).toBe(201);
    expect(r.body.tasks).toHaveLength(2);
    expect(r.body.tasks[0]).toMatchObject({ title: 'Ligar para o cliente', startTime: '09:00', priority: 'urgent' });
    expect(r.body.tasks[0].subtasks).toHaveLength(2);
    // semanal cai no primeiro dia escolhido (quarta, 05/03/2031)
    expect(r.body.tasks[1].date).toBe('2031-03-05');

    const prog = (await agent.get(`/api/workflows/${id}/progress`)).body.items;
    expect(prog.map((p: any) => p.nodeId).sort()).toEqual(['a', 'b']);

    // reenviar com "substituir" não duplica
    const again = await agent.post(`/api/workflows/${id}/schedule`).send({ items, replace: true });
    expect(again.body.removed).toBe(2);
    expect((await agent.get(`/api/workflows/${id}/progress`)).body.items).toHaveLength(2);

    // vincula a um cliente
    const cl = (await agent.post('/api/clients').send({ name: 'Padaria Sol' })).body.client;
    const withClient = await agent.post(`/api/workflows/${id}/schedule`).send({ items: [items[0]], clientId: cl.id });
    expect(withClient.body.tasks[0].title).toBe('Ligar para o cliente — Padaria Sol');
  });

  it('isolamento entre usuários', async () => {
    const a = await newUser();
    const b = await newUser();
    const w = (await a.agent.post('/api/workflows').send({ name: 'Meu' })).body.workflow;
    expect((await b.agent.get(`/api/workflows/${w.id}`)).status).toBe(404);
    expect((await b.agent.put(`/api/workflows/${w.id}`).send({ name: 'x' })).status).toBe(404);
    expect((await b.agent.delete(`/api/workflows/${w.id}`)).status).toBe(404);
    expect((await b.agent.get('/api/workflows')).body.workflows).toHaveLength(0);
  });
});
