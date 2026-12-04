import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { HttpError, notFound } from '../lib/errors.js';
import { occurrenceFrom, type TaskRow } from '../lib/occurrences.js';
import { DATE_RE, TIME_RE, nowIn } from '../lib/time.js';
import { userId } from '../middleware/auth.js';
import { getSettings } from './settings.js';
import { insertTask } from './tasks.js';

export const clientsRouter = Router();

const optional = (max: number) => z.string().trim().max(max).transform((v) => (v === '' ? null : v)).nullable().optional();

const clientSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome do cliente.').max(120),
  phone: optional(40),
  email: optional(160),
  company: optional(120),
  notes: z.string().max(5000).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

const cols = `c.id, c.name, c.phone, c.email, c.company, c.notes, c.status, c.created_at AS "createdAt"`;

const listSql = `
  SELECT ${cols},
    coalesce((SELECT sum(s.monthly_value) FROM client_systems s WHERE s.client_id = c.id AND s.status = 'active'), 0)::float8 AS mrr,
    (SELECT count(*)::int FROM client_systems s WHERE s.client_id = c.id) AS "systemsCount",
    (SELECT count(*)::int FROM client_systems s WHERE s.client_id = c.id AND s.status = 'active') AS "activeSystems",
    (SELECT min(t.date) FROM tasks t WHERE t.client_id = c.id AND t.status <> 'done') AS "nextFollowup"
  FROM clients c`;

clientsRouter.get('/', async (req, res) => {
  const { rows } = await query(`${listSql} WHERE c.user_id = $1 ORDER BY lower(c.name)`, [userId(req)]);
  res.json({ clients: rows });
});

clientsRouter.post('/', async (req, res) => {
  const b = clientSchema.parse(req.body);
  const { rows } = await query(
    `INSERT INTO clients (user_id, name, phone, email, company, notes, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [userId(req), b.name, b.phone ?? null, b.email ?? null, b.company ?? null, b.notes ?? '', b.status ?? 'active'],
  );
  const c = await query(`${listSql} WHERE c.id = $1`, [rows[0].id]);
  res.status(201).json({ client: c.rows[0] });
});

clientsRouter.get('/:id', async (req, res) => {
  const uid = userId(req);
  const c = await query(`${listSql} WHERE c.id = $1 AND c.user_id = $2`, [req.params.id, uid]);
  if (!c.rows[0]) throw notFound('Cliente');
  const systems = await query(systemSql + ' WHERE s.client_id = $1 AND s.user_id = $2 ORDER BY s.created_at', [req.params.id, uid]);
  const { rows: tasks } = await query<TaskRow>(
    `SELECT * FROM tasks WHERE client_id = $1 AND user_id = $2 ORDER BY (status = 'done'), date, start_time NULLS LAST LIMIT 100`,
    [req.params.id, uid],
  );
  res.json({ client: c.rows[0], systems: systems.rows, followups: tasks.map((t) => occurrenceFrom(t, t.date)) });
});

clientsRouter.patch('/:id', async (req, res) => {
  const b = clientSchema.partial().parse(req.body);
  const sets: string[] = [];
  const vals: unknown[] = [];
  const map: Record<string, string> = { name: 'name', phone: 'phone', email: 'email', company: 'company', notes: 'notes', status: 'status' };
  for (const [k, col] of Object.entries(map)) {
    if ((b as any)[k] !== undefined) { vals.push((b as any)[k]); sets.push(`${col} = $${vals.length + 2}`); }
  }
  if (sets.length) {
    const r = await query(`UPDATE clients SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING id`, [req.params.id, userId(req), ...vals]);
    if (!r.rowCount) throw notFound('Cliente');
  }
  const c = await query(`${listSql} WHERE c.id = $1 AND c.user_id = $2`, [req.params.id, userId(req)]);
  if (!c.rows[0]) throw notFound('Cliente');
  res.json({ client: c.rows[0] });
});

/** Apaga o cliente e seus sistemas; os lembretes de pós-venda permanecem (sem vínculo). */
clientsRouter.delete('/:id', async (req, res) => {
  const r = await query('DELETE FROM clients WHERE id = $1 AND user_id = $2', [req.params.id, userId(req)]);
  if (!r.rowCount) throw notFound('Cliente');
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Pós-venda: cria lembretes na agenda ligados ao cliente              */
/* ------------------------------------------------------------------ */
const followupSchema = z.object({
  items: z
    .array(
      z
        .object({
          days: z.number().int().min(0).max(1500).optional(),
          date: z.string().regex(DATE_RE).optional(),
          time: z.string().regex(TIME_RE).nullable().optional(),
          text: z.string().trim().max(160).optional(),
        })
        .refine((i) => i.days !== undefined || i.date, 'Informe quando (dias ou data).'),
    )
    .min(1, 'Escolha ao menos um pós-venda.')
    .max(12),
  systemId: z.string().uuid().nullable().optional(),
});

function defaultText(days: number) {
  return days <= 3 ? 'Primeiro contato pós-venda' : days <= 10 ? 'Ver como o sistema está funcionando' : days <= 35 ? 'Tirar dúvidas e pedir feedback' : 'Revisão e novas necessidades';
}

async function ensureFollowupList(uid: string) {
  const f = await query('SELECT id FROM categories WHERE user_id = $1 AND name = $2 LIMIT 1', [uid, 'Pós-venda']);
  if (f.rows[0]) return f.rows[0].id as string;
  const c = await query(
    `INSERT INTO categories (user_id, name, color, icon, position)
     VALUES ($1, 'Pós-venda', '#ff9500', 'star', (SELECT coalesce(max(position) + 1, 0) FROM categories WHERE user_id = $1)) RETURNING id`,
    [uid],
  );
  return c.rows[0].id as string;
}

clientsRouter.post('/:id/followups', async (req, res) => {
  const uid = userId(req);
  const { items, systemId } = followupSchema.parse(req.body);
  const c = await query('SELECT id, name FROM clients WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
  if (!c.rows[0]) throw notFound('Cliente');
  let systemName: string | null = null;
  if (systemId) {
    const s = await query('SELECT name FROM client_systems WHERE id = $1 AND user_id = $2', [systemId, uid]);
    if (!s.rows[0]) throw new HttpError(400, 'Sistema inválido.', 'invalid_system');
    systemName = s.rows[0].name;
  }
  const settings = await getSettings(uid);
  const base = nowIn(settings.timezone).startOf('day');
  const listId = await ensureFollowupList(uid);

  const created = await withTransaction(async (db) => {
    const out: TaskRow[] = [];
    for (const i of items) {
      const date = i.date ?? base.plus({ days: i.days! }).toISODate()!;
      const text = i.text || defaultText(i.days ?? Math.max(0, Math.round((Date.parse(date) - Date.parse(base.toISODate()!)) / 86400000)));
      const title = `Pós-venda — ${c.rows[0].name}: ${text}${systemName ? ` (${systemName})` : ''}`.slice(0, 200);
      out.push(
        await insertTask(db, uid, {
          title, description: '', notes: '', date, startTime: i.time ?? null, endTime: null, categoryId: listId,
          priority: 'medium', status: 'pending', recurrence: null, reminders: [0], clientId: c.rows[0].id,
        }),
      );
    }
    return out;
  });
  res.status(201).json({ followups: created.map((t) => occurrenceFrom(t, t.date)) });
});

/* ------------------------------------------------------------------ */
/* Sistemas vendidos                                                   */
/* ------------------------------------------------------------------ */
export const systemsRouter = Router();

const systemSql = `
  SELECT s.id, s.client_id AS "clientId", c.name AS "clientName", s.name, s.status,
         s.monthly_value::float8 AS "monthlyValue", s.setup_value::float8 AS "setupValue", s.setup_date AS "setupDate",
         s.monthly_cost::float8 AS "monthlyCost", s.billing_start AS "billingStart", s.billing_day AS "billingDay",
         s.url, s.notes, s.created_at AS "createdAt"
  FROM client_systems s LEFT JOIN clients c ON c.id = s.client_id`;

const money = z.number().min(0).max(1_000_000_000);
const nullableDate = z.string().regex(DATE_RE, 'Data inválida.').nullable();

const systemSchema = z.object({
  clientId: z.string().uuid().nullable(),
  name: z.string().trim().min(1, 'Informe o nome do sistema.').max(160),
  status: z.enum(['lead', 'building', 'active', 'paused', 'cancelled']),
  monthlyValue: money,
  setupValue: money,
  setupDate: nullableDate,
  monthlyCost: money,
  billingStart: nullableDate,
  billingDay: z.number().int().min(1).max(31).nullable(),
  url: z.string().trim().max(500).transform((v) => (v === '' ? null : v)).nullable(),
  notes: z.string().max(5000),
});

async function assertClient(uid: string, clientId: string | null | undefined) {
  if (!clientId) return;
  const r = await query('SELECT 1 FROM clients WHERE id = $1 AND user_id = $2', [clientId, uid]);
  if (!r.rowCount) throw new HttpError(400, 'Cliente inválido.', 'invalid_client');
}

systemsRouter.get('/', async (req, res) => {
  const { rows } = await query(`${systemSql} WHERE s.user_id = $1 ORDER BY s.created_at DESC`, [userId(req)]);
  res.json({ systems: rows });
});

systemsRouter.post('/', async (req, res) => {
  const uid = userId(req);
  const b = systemSchema
    .partial({ clientId: true, status: true, monthlyValue: true, setupValue: true, setupDate: true, monthlyCost: true, billingStart: true, billingDay: true, url: true, notes: true })
    .parse(req.body);
  await assertClient(uid, b.clientId);
  const { rows } = await query(
    `INSERT INTO client_systems (user_id, client_id, name, status, monthly_value, setup_value, setup_date, monthly_cost, billing_start, billing_day, url, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [uid, b.clientId ?? null, b.name, b.status ?? 'active', b.monthlyValue ?? 0, b.setupValue ?? 0, b.setupDate ?? null, b.monthlyCost ?? 0, b.billingStart ?? null, b.billingDay ?? null, b.url ?? null, b.notes ?? ''],
  );
  const s = await query(`${systemSql} WHERE s.id = $1`, [rows[0].id]);
  res.status(201).json({ system: s.rows[0] });
});

systemsRouter.patch('/:id', async (req, res) => {
  const uid = userId(req);
  const b = systemSchema.partial().parse(req.body);
  if (b.clientId !== undefined) await assertClient(uid, b.clientId);
  const map: Record<string, string> = {
    clientId: 'client_id', name: 'name', status: 'status', monthlyValue: 'monthly_value', setupValue: 'setup_value', setupDate: 'setup_date',
    monthlyCost: 'monthly_cost', billingStart: 'billing_start', billingDay: 'billing_day', url: 'url', notes: 'notes',
  };
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of Object.entries(map)) {
    if ((b as any)[k] !== undefined) { vals.push((b as any)[k]); sets.push(`${col} = $${vals.length + 2}`); }
  }
  if (sets.length) {
    const r = await query(`UPDATE client_systems SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING id`, [req.params.id, uid, ...vals]);
    if (!r.rowCount) throw notFound('Sistema');
  }
  const s = await query(`${systemSql} WHERE s.id = $1 AND s.user_id = $2`, [req.params.id, uid]);
  if (!s.rows[0]) throw notFound('Sistema');
  res.json({ system: s.rows[0] });
});

systemsRouter.delete('/:id', async (req, res) => {
  const r = await query('DELETE FROM client_systems WHERE id = $1 AND user_id = $2', [req.params.id, userId(req)]);
  if (!r.rowCount) throw notFound('Sistema');
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Resumo financeiro                                                   */
/* ------------------------------------------------------------------ */
export const financeRouter = Router();

financeRouter.get('/summary', async (req, res) => {
  const uid = userId(req);
  const q = z.object({ months: z.coerce.number().int().min(1).max(36).default(12), includeLeads: z.enum(['0', '1']).default('0') }).parse(req.query);
  const settings = await getSettings(uid);
  const { rows } = await query(
    `SELECT status, monthly_value::float8 AS monthly_value, setup_value::float8 AS setup_value, setup_date, monthly_cost::float8 AS monthly_cost,
            billing_start, client_id FROM client_systems WHERE user_id = $1`,
    [uid],
  );
  const clients = await query('SELECT count(*)::int AS total, count(*) FILTER (WHERE status = \'active\')::int AS active FROM clients WHERE user_id = $1', [uid]);
  const { summarize } = await import('../lib/finance.js');
  res.json({
    ...summarize(rows as any, nowIn(settings.timezone).toISODate()!, q.months, q.includeLeads === '1'),
    clientsTotal: clients.rows[0].total,
    clientsActive: clients.rows[0].active,
  });
});
