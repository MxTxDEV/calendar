import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { HttpError, notFound } from '../lib/errors.js';
import { LEVEL_TO_PRIORITY, defaultReminders } from '../lib/nlp.js';
import { occurrenceFrom, type Subtask } from '../lib/occurrences.js';
import { recurrenceSchema } from '../lib/recurrence.js';
import { DATE_RE, TIME_RE, addDays } from '../lib/time.js';
import { userId } from '../middleware/auth.js';
import { insertTask } from './tasks.js';

export const workflowsRouter = Router();

const num = z.number().finite().min(-100000).max(100000);
const side = z.enum(['top', 'right', 'bottom', 'left']);

const dataSchema = z.object({
  nodes: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        type: z.string().min(1).max(40),
        x: num,
        y: num,
        label: z.string().max(160).default(''),
        color: z.string().max(20).nullable().optional(),
        // aparência (movimento e brilho)
        anim: z.string().max(20).nullable().optional(),
        glow: z.boolean().optional(),
        icon: z.string().max(40).nullable().optional(),
        // passo a passo: vira tarefa na agenda
        step: z
          .object({
            enabled: z.boolean().optional(),
            title: z.string().max(200).optional(),
            days: z.number().int().min(0).max(1500).optional(),
            time: z.string().max(5).nullable().optional(),
            level: z.number().int().min(1).max(3).optional(),
            notes: z.string().max(5000).optional(),
            list: z.string().max(3000).optional(),
            repeat: z.enum(['none', 'daily', 'weekdays', 'weekly', 'monthly']).optional(),
            weekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
          })
          .optional(),
      }),
    )
    .max(400),
  edges: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        from: z.object({ node: z.string().min(1).max(40), side }),
        to: z.object({ node: z.string().min(1).max(40), side }),
        label: z.string().max(120).default(''),
        color: z.string().max(20).nullable().optional(),
        animated: z.boolean().nullable().optional(),
      }),
    )
    .max(800),
  fx: z.object({ edges: z.boolean().optional() }).optional(),
  view: z.object({ x: num, y: num, zoom: z.number().min(0.1).max(4) }).default({ x: 0, y: 0, zoom: 1 }),
});

const emptyData = { nodes: [], edges: [], view: { x: 0, y: 0, zoom: 1 } };

/** remove setas que apontam para blocos que não existem */
function clean(data: z.infer<typeof dataSchema>) {
  const ids = new Set(data.nodes.map((n) => n.id));
  return { ...data, edges: data.edges.filter((e) => ids.has(e.from.node) && ids.has(e.to.node)) };
}

workflowsRouter.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT id, name, updated_at AS "updatedAt", jsonb_array_length(data->'nodes') AS "nodeCount"
       FROM workflows WHERE user_id = $1 ORDER BY updated_at DESC`,
    [userId(req)],
  );
  res.json({ workflows: rows });
});

workflowsRouter.post('/', async (req, res) => {
  const b = z.object({ name: z.string().trim().min(1, 'Dê um nome ao fluxo.').max(120), data: dataSchema.optional() }).parse(req.body);
  const { rows } = await query(
    `INSERT INTO workflows (user_id, name, data) VALUES ($1, $2, $3) RETURNING id, name, data, updated_at AS "updatedAt"`,
    [userId(req), b.name, JSON.stringify(b.data ? clean(b.data) : emptyData)],
  );
  res.status(201).json({ workflow: rows[0] });
});

workflowsRouter.get('/:id', async (req, res) => {
  const { rows } = await query('SELECT id, name, data, updated_at AS "updatedAt" FROM workflows WHERE id = $1 AND user_id = $2', [req.params.id, userId(req)]);
  if (!rows[0]) throw notFound('Fluxo');
  res.json({ workflow: rows[0] });
});

/** Salvamento automático do quadro (nome e/ou conteúdo). */
workflowsRouter.put('/:id', async (req, res) => {
  const b = z.object({ name: z.string().trim().min(1).max(120).optional(), data: dataSchema.optional() }).parse(req.body);
  const { rows } = await query(
    `UPDATE workflows SET name = coalesce($3, name), data = coalesce($4::jsonb, data), updated_at = now()
      WHERE id = $1 AND user_id = $2 RETURNING id, name, updated_at AS "updatedAt"`,
    [req.params.id, userId(req), b.name ?? null, b.data ? JSON.stringify(clean(b.data)) : null],
  );
  if (!rows[0]) throw notFound('Fluxo');
  res.json({ workflow: rows[0] });
});

workflowsRouter.post('/:id/duplicate', async (req, res) => {
  const { rows } = await query(
    `INSERT INTO workflows (user_id, name, data) SELECT user_id, left(name || ' (cópia)', 120), data FROM workflows WHERE id = $1 AND user_id = $2
     RETURNING id, name, updated_at AS "updatedAt"`,
    [req.params.id, userId(req)],
  );
  if (!rows[0]) throw notFound('Fluxo');
  res.status(201).json({ workflow: rows[0] });
});

workflowsRouter.delete('/:id', async (req, res) => {
  const r = await query('DELETE FROM workflows WHERE id = $1 AND user_id = $2', [req.params.id, userId(req)]);
  if (!r.rowCount) throw notFound('Fluxo');
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Passo a passo -> tarefas na agenda                                  */
/* ------------------------------------------------------------------ */
const scheduleSchema = z.object({
  items: z
    .array(
      z.object({
        nodeId: z.string().min(1).max(40),
        title: z.string().trim().min(1, 'Todo passo precisa de um título.').max(200),
        date: z.string().regex(DATE_RE),
        time: z.string().regex(TIME_RE).nullable().optional(),
        level: z.number().int().min(1).max(3).default(1),
        notes: z.string().max(5000).default(''),
        checklist: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
        recurrence: recurrenceSchema.nullable().optional(),
      }),
    )
    .min(1, 'Marque ao menos um passo.')
    .max(80),
  clientId: z.string().uuid().nullable().optional(),
  replace: z.boolean().default(false),
});

async function ensureList(uid: string, name: string) {
  const f = await query('SELECT id FROM categories WHERE user_id = $1 AND name = $2 LIMIT 1', [uid, name]);
  if (f.rows[0]) return f.rows[0].id as string;
  const c = await query(
    `INSERT INTO categories (user_id, name, color, icon, position)
     VALUES ($1, $2, '#5856d6', 'star', (SELECT coalesce(max(position) + 1, 0) FROM categories WHERE user_id = $1)) RETURNING id`,
    [uid, name],
  );
  return c.rows[0].id as string;
}

/** semanal: a primeira data precisa cair num dos dias escolhidos */
function alignWeekly(date: string, days?: number[]) {
  if (!days?.length) return date;
  for (let i = 0; i < 7; i++) {
    const d = addDays(date, i);
    const iso = ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
    if (days.includes(iso)) return d;
  }
  return date;
}

workflowsRouter.post('/:id/schedule', async (req, res) => {
  const uid = userId(req);
  const b = scheduleSchema.parse(req.body);
  const w = await query('SELECT id, name FROM workflows WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
  if (!w.rows[0]) throw notFound('Fluxo');
  let clientName: string | null = null;
  if (b.clientId) {
    const c = await query('SELECT name FROM clients WHERE id = $1 AND user_id = $2', [b.clientId, uid]);
    if (!c.rows[0]) throw new HttpError(400, 'Cliente inválido.', 'invalid_client');
    clientName = c.rows[0].name;
  }
  const listId = await ensureList(uid, 'Fluxos');

  const created = await withTransaction(async (db) => {
    let removed = 0;
    if (b.replace) {
      const r = await db.query(`DELETE FROM tasks WHERE workflow_id = $1 AND user_id = $2 AND status <> 'done'`, [w.rows[0].id, uid]);
      removed = r.rowCount ?? 0;
    }
    const out = [];
    for (const [i, it] of b.items.entries()) {
      const rec = it.recurrence ?? null;
      const date = rec?.freq === 'weekly' ? alignWeekly(it.date, rec.byWeekday) : it.date;
      const title = (clientName && !it.title.includes(clientName) ? `${it.title} — ${clientName}` : it.title).slice(0, 200);
      out.push(
        await insertTask(
          db,
          uid,
          {
            title,
            description: `Fluxo “${w.rows[0].name}” — etapa ${i + 1} de ${b.items.length}`,
            notes: it.notes,
            date,
            startTime: it.time ?? null,
            endTime: null,
            categoryId: listId,
            priority: LEVEL_TO_PRIORITY[it.level as 1 | 2 | 3],
            status: 'pending',
            recurrence: rec,
            reminders: defaultReminders(it.level as 1 | 2 | 3, Boolean(it.time)),
            clientId: b.clientId ?? null,
            workflowId: w.rows[0].id,
            workflowNode: it.nodeId,
          },
          it.checklist.map((t) => ({ title: t, done: false })),
        ),
      );
    }
    return { out, removed };
  });
  const subs = await query<Subtask & { task_id: string }>(
    'SELECT id, task_id, title, done, position FROM subtasks WHERE task_id = ANY($1::uuid[]) ORDER BY position',
    [created.out.map((t) => t.id)],
  );
  res.status(201).json({
    tasks: created.out.map((t) => occurrenceFrom(t, t.date, undefined, subs.rows.filter((x) => x.task_id === t.id))),
    removed: created.removed,
  });
});

/** Situação de cada etapa já enviada para a agenda (para marcar o quadro). */
workflowsRouter.get('/:id/progress', async (req, res) => {
  const { rows } = await query(
    `SELECT workflow_node AS "nodeId", id AS "taskId", date::text AS date, start_time AS "startTime", status, (recurrence IS NOT NULL) AS recurring
       FROM tasks WHERE workflow_id = $1 AND user_id = $2 AND workflow_node IS NOT NULL ORDER BY date`,
    [req.params.id, userId(req)],
  );
  res.json({ items: rows });
});
