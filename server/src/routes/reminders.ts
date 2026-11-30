import { Router } from 'express';
import { z } from 'zod';
import { pool, query, withTransaction } from '../db/pool.js';
import { LEVEL_TO_PRIORITY, parseReminder } from '../lib/nlp.js';
import {
  isOverdue, listOccurrences, loadSubtasks, occurrenceFrom, sortOccurrences,
  type ExceptionRow, type Occurrence, type TaskRow,
} from '../lib/occurrences.js';
import { addDays, nowIn } from '../lib/time.js';
import { userId } from '../middleware/auth.js';
import { getSettings } from './settings.js';
import { insertTask } from './tasks.js';

export const remindersRouter = Router();

const COMPLETED_LIMIT = 100;

/**
 * Visão no estilo "Lembretes" da Apple: tudo o que está em aberto (uma entrada por tarefa; nas recorrentes,
 * a próxima ocorrência) e as últimas concluídas. As listas inteligentes (Hoje, Agendados…) são derivadas no app.
 */
remindersRouter.get('/', async (req, res) => {
  const uid = userId(req);
  const settings = await getSettings(uid);
  const tz = settings.timezone;
  const now = new Date();
  const today = nowIn(tz, now).toISODate()!;

  // avulsas em aberto, em qualquer data
  const { rows: oneOff } = await query<TaskRow>(
    `SELECT * FROM tasks WHERE user_id = $1 AND recurrence IS NULL AND status <> 'done' ORDER BY date, start_time NULLS LAST LIMIT 1000`,
    [uid],
  );
  const subs = await loadSubtasks(oneOff.map((t) => t.id), pool);
  const open: Occurrence[] = oneOff.map((t) => occurrenceFrom(t, t.date, undefined, subs.get(t.id) ?? []));

  // recorrentes: primeira ocorrência não concluída (a partir de 14 dias atrás)
  const window = await listOccurrences(uid, addDays(today, -14), addDays(today, 366));
  const seen = new Set<string>();
  for (const o of window) {
    if (!o.recurring || o.status === 'done' || seen.has(o.taskId)) continue;
    seen.add(o.taskId);
    open.push(o);
  }
  sortOccurrences(open);
  for (const o of open) o.overdue = isOverdue(o, tz, now);

  // concluídas recentemente
  const { rows: doneOne } = await query<TaskRow>(
    `SELECT * FROM tasks WHERE user_id = $1 AND recurrence IS NULL AND status = 'done' ORDER BY completed_at DESC NULLS LAST LIMIT $2`,
    [uid, COMPLETED_LIMIT],
  );
  const { rows: doneRec } = await query<TaskRow & ExceptionRow & { exception_completed: Date | null }>(
    `SELECT t.*, e.occurrence_date, e.status AS ex_status, e.completed_at AS exception_completed, e.deleted, e.new_date,
            e.new_start_time, e.new_end_time, e.time_overridden, e.task_id
       FROM task_exceptions e JOIN tasks t ON t.id = e.task_id
      WHERE t.user_id = $1 AND e.status = 'done' AND NOT e.deleted
      ORDER BY e.completed_at DESC NULLS LAST LIMIT $2`,
    [uid, COMPLETED_LIMIT],
  );
  const completed: Occurrence[] = [
    ...doneOne.map((t) => occurrenceFrom(t, t.date)),
    ...doneRec.map((r: any) =>
      occurrenceFrom(r as TaskRow, r.occurrence_date, {
        task_id: r.task_id, occurrence_date: r.occurrence_date, status: 'done', completed_at: r.exception_completed,
        deleted: false, new_date: r.new_date, new_start_time: r.new_start_time, new_end_time: r.new_end_time, time_overridden: r.time_overridden,
      }),
    ),
  ]
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    .slice(0, COMPLETED_LIMIT);

  const counts = {
    today: open.filter((o) => o.date <= today).length,
    scheduled: open.filter((o) => o.date > today).length,
    all: open.length,
    urgent: open.filter((o) => o.level === 3).length,
    completed: completed.length,
  };
  res.json({ today, timezone: tz, open, completed, counts });
});

const parseSchema = z.object({ text: z.string().trim().min(1, 'Diga ou escreva o lembrete.').max(1000), categoryId: z.string().uuid().nullable().optional() });

async function parseFor(uid: string, text: string, fallbackCategory?: string | null) {
  const settings = await getSettings(uid);
  const { rows: categories } = await query<{ id: string; name: string }>('SELECT id, name FROM categories WHERE user_id = $1', [uid]);
  const draft = parseReminder(text, { now: nowIn(settings.timezone), categories });
  if (!draft.categoryId && fallbackCategory && categories.some((c) => c.id === fallbackCategory)) draft.categoryId = fallbackCategory;
  return draft;
}

/** Interpreta uma frase e devolve o rascunho para o usuário confirmar. */
remindersRouter.post('/parse', async (req, res) => {
  const { text, categoryId } = parseSchema.parse(req.body);
  const draft = await parseFor(userId(req), text, categoryId);
  res.json({ draft: { ...draft, priority: LEVEL_TO_PRIORITY[draft.level] } });
});

/** Interpreta e cria o lembrete de uma vez (barra de "Nova Lembrança"). */
remindersRouter.post('/quick', async (req, res) => {
  const uid = userId(req);
  const { text, categoryId } = parseSchema.parse(req.body);
  const d = await parseFor(uid, text, categoryId);
  const task = await withTransaction((db) =>
    insertTask(db, uid, {
      title: d.title, description: '', notes: '', date: d.date, startTime: d.startTime, endTime: d.endTime,
      categoryId: d.categoryId, priority: LEVEL_TO_PRIORITY[d.level], status: 'pending', recurrence: d.recurrence, reminders: d.reminders,
    }),
  );
  const created = occurrenceFrom(task, task.date);
  res.status(201).json({ task: created, draft: { ...d, priority: LEVEL_TO_PRIORITY[d.level] } });
});
