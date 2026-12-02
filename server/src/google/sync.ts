import { pool, query } from '../db/pool.js';
import { config } from '../config.js';
import { nowIn } from '../lib/time.js';
import { getSettings } from '../routes/settings.js';
import { accessTokenFor, forgetToken, gcal, GoogleError } from './client.js';
import { buildDesired, eventIdFor } from './events.js';

export interface SyncResult { created: number; updated: number; deleted: number; remaining: number; skipped?: boolean; error?: string }

interface Account {
  user_id: string; refresh_token_enc: string; calendar_id: string; sync_allday: boolean; status: string;
}

const MAX_OPS = 60;
const MAX_ROUNDS = 3;

async function ensureCalendar(token: string, acct: Account, tz: string): Promise<string> {
  const r = await gcal(token, 'GET', `/calendars/${encodeURIComponent(acct.calendar_id)}`);
  if (r.status === 200) return acct.calendar_id;
  if (r.status !== 404 && r.status !== 410) throw new GoogleError(r.status, r.json?.error?.message ?? 'Falha ao acessar o calendário');
  // o usuário apagou o calendário "MyDay" no Google: cria outro e recomeça o mapa
  const c = await gcal(token, 'POST', '/calendars', { summary: 'MyDay', description: 'Compromissos do app MyDay', timeZone: tz });
  if (c.status >= 300) throw new GoogleError(c.status, c.json?.error?.message ?? 'Falha ao criar o calendário');
  await query('UPDATE google_accounts SET calendar_id = $2 WHERE user_id = $1', [acct.user_id, c.json.id]);
  await query('DELETE FROM google_event_map WHERE user_id = $1', [acct.user_id]);
  return c.json.id as string;
}

async function reconcile(acct: Account): Promise<SyncResult> {
  const uid = acct.user_id;
  const settings = await getSettings(uid);
  const tz = settings.timezone;
  const today = nowIn(tz).toISODate()!;
  const desired = await buildDesired(uid, tz, today, config.appUrl, acct.sync_allday);
  const { rows: mapped } = await query<{ key: string; event_id: string; hash: string }>('SELECT key, event_id, hash FROM google_event_map WHERE user_id = $1', [uid]);
  const map = new Map(mapped.map((m) => [m.key, m]));
  const wanted = new Set(desired.map((d) => d.key));

  let upserts = desired.filter((d) => map.get(d.key)?.hash !== d.hash);
  let deletes = mapped.filter((m) => !wanted.has(m.key));
  const result: SyncResult = { created: 0, updated: 0, deleted: 0, remaining: 0 };
  if (!upserts.length && !deletes.length) return result;

  const token = await accessTokenFor(uid, acct.refresh_token_enc);
  let calendarId = await ensureCalendar(token, acct, tz);
  if (calendarId !== acct.calendar_id) {
    // calendário novo: o mapa antigo não vale mais, então reenvia tudo
    acct.calendar_id = calendarId; map.clear(); upserts = desired; deletes = [];
  }
  const cal = encodeURIComponent(calendarId);
  let ops = 0;

  for (const d of upserts) {
    if (ops >= MAX_OPS) { result.remaining++; continue; }
    ops++;
    const known = map.get(d.key);
    const id = known?.event_id ?? eventIdFor(uid, d.key);
    let r = known ? await gcal(token, 'PUT', `/calendars/${cal}/events/${id}`, d.event) : { status: 0, json: {} };
    let created = false;
    if (!known || r.status === 404 || r.status === 410) {
      r = await gcal(token, 'POST', `/calendars/${cal}/events`, { ...d.event, id });
      created = true;
      if (r.status === 409) { // já existe (ex.: mapa perdido): atualiza
        r = await gcal(token, 'PUT', `/calendars/${cal}/events/${id}`, d.event);
        created = false;
      }
    }
    if (r.status >= 300) throw new GoogleError(r.status, `${r.json?.error?.message ?? 'erro'} (${d.key})`);
    await query(
      `INSERT INTO google_event_map (user_id, key, event_id, hash) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, key) DO UPDATE SET event_id = EXCLUDED.event_id, hash = EXCLUDED.hash, updated_at = now()`,
      [uid, d.key, id, d.hash],
    );
    if (created) result.created++; else result.updated++;
  }

  for (const m of deletes) {
    if (ops >= MAX_OPS) { result.remaining++; continue; }
    ops++;
    const r = await gcal(token, 'DELETE', `/calendars/${cal}/events/${m.event_id}`);
    if (r.status >= 300 && r.status !== 404 && r.status !== 410) throw new GoogleError(r.status, r.json?.error?.message ?? 'Falha ao remover evento');
    await query('DELETE FROM google_event_map WHERE user_id = $1 AND key = $2', [uid, m.key]);
    result.deleted++;
  }
  return result;
}

/**
 * Reconcilia os lembretes do usuário com o calendário "MyDay" no Google.
 * É idempotente: só envia o que mudou (comparando hash) e remove o que deixou de existir.
 * Uma trava no banco impede duas sincronizações simultâneas; mudanças que chegam durante uma
 * sincronização marcam `sync_dirty` e disparam nova rodada.
 */
export async function syncUser(userId: string): Promise<SyncResult | null> {
  const lock = await query<Account>(
    `UPDATE google_accounts SET sync_lock_until = now() + interval '2 minutes', sync_dirty = false
      WHERE user_id = $1 AND status = 'ok' AND (sync_lock_until IS NULL OR sync_lock_until < now())
      RETURNING user_id, refresh_token_enc, calendar_id, sync_allday, status`,
    [userId],
  );
  const acct = lock.rows[0];
  if (!acct) {
    await query(`UPDATE google_accounts SET sync_dirty = true WHERE user_id = $1`, [userId]);
    return { created: 0, updated: 0, deleted: 0, remaining: 0, skipped: true };
  }
  const total: SyncResult = { created: 0, updated: 0, deleted: 0, remaining: 0 };
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const r = await reconcile(acct);
      total.created += r.created; total.updated += r.updated; total.deleted += r.deleted; total.remaining = r.remaining;
      const { rows } = await query<{ sync_dirty: boolean }>('SELECT sync_dirty FROM google_accounts WHERE user_id = $1', [userId]);
      if (!rows[0]?.sync_dirty && !r.remaining) break;
      await query('UPDATE google_accounts SET sync_dirty = false WHERE user_id = $1', [userId]);
    }
    await query(`UPDATE google_accounts SET last_sync_at = now(), last_error = NULL, sync_dirty = $2 WHERE user_id = $1`, [userId, total.remaining > 0]);
  } catch (err: any) {
    forgetToken(userId);
    const reauth = err instanceof GoogleError && (err.reauth || err.status === 401);
    const msg = String(err?.message ?? err).slice(0, 400);
    console.error('[google] falha na sincronização', userId, msg);
    await query(`UPDATE google_accounts SET status = $2, last_error = $3, sync_dirty = true WHERE user_id = $1`, [userId, reauth ? 'needs_reauth' : 'ok', msg]);
    total.error = msg;
  } finally {
    await query('UPDATE google_accounts SET sync_lock_until = NULL WHERE user_id = $1', [userId]);
  }
  return total;
}

/** Sincroniza quem está com pendências (chamado a cada minuto pelo agendador). */
export async function syncPending() {
  const { rows } = await query<{ user_id: string }>(
    `SELECT user_id FROM google_accounts WHERE status = 'ok' AND (sync_dirty OR last_sync_at IS NULL OR last_sync_at < now() - interval '15 minutes')`,
  );
  for (const r of rows) await syncUser(r.user_id).catch((e) => console.error('[google] syncPending', e));
  return rows.length;
}

/** Marca como pendente e sincroniza em segundo plano (sobrevive ao fim da resposta na Vercel). */
export function scheduleSync(userId: string, track?: (p: Promise<unknown>) => void) {
  const p = (async () => {
    const r = await query(`UPDATE google_accounts SET sync_dirty = true WHERE user_id = $1 AND status = 'ok' RETURNING 1`, [userId]);
    if (r.rowCount) await syncUser(userId);
  })().catch((e) => console.error('[google] scheduleSync', e));
  track?.(p);
  return p;
}

void pool;
