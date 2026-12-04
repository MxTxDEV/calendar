import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { notFound } from '../lib/errors.js';
import { userId } from '../middleware/auth.js';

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
      }),
    )
    .max(800),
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
