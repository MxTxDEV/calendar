import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db/pool.js';
import {
  SCOPE_APP, SCOPE_READ, SCOPES, GoogleError, emailFromIdToken, exchangeCode, forgetToken, gcal, getCredentials, googleUrls, redirectUri, revokeToken, saveCredentials,
} from '../google/client.js';
import { importFromGoogle, listCalendars } from '../google/import.js';
import { scheduleSync, syncUser } from '../google/sync.js';
import { encrypt } from '../lib/crypto.js';
import { HttpError } from '../lib/errors.js';
import { requireAuth, userId } from '../middleware/auth.js';
import { getSettings } from './settings.js';

export const googleRouter = Router();

const origin = (req: any) => `${req.protocol}://${req.get('host')}`;

function signState(uid: string) {
  const exp = Date.now() + 10 * 60_000;
  const body = `${uid}.${exp}`;
  const mac = crypto.createHmac('sha256', config.sessionSecret || 'dev-secret').update(body).digest('base64url');
  return `${body}.${mac}`;
}
function checkState(state: string, uid: string) {
  const [u, exp, mac] = state.split('.');
  if (!u || !exp || !mac || u !== uid || Number(exp) < Date.now()) return false;
  const expected = crypto.createHmac('sha256', config.sessionSecret || 'dev-secret').update(`${u}.${exp}`).digest('base64url');
  return expected.length === mac.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(mac));
}

async function isOwner(uid: string) {
  const { rows } = await query('SELECT id FROM users ORDER BY created_at LIMIT 1');
  return rows[0]?.id === uid;
}

googleRouter.get('/status', requireAuth, async (req, res) => {
  const uid = userId(req);
  const creds = await getCredentials();
  const { rows } = await query(
    `SELECT email, calendar_id, status, sync_allday, can_import, last_sync_at, last_error FROM google_accounts WHERE user_id = $1`,
    [uid],
  );
  const a = rows[0];
  res.json({
    configured: !!creds,
    owner: await isOwner(uid),
    redirectUri: redirectUri(origin(req)),
    connected: !!a,
    account: a
      ? { email: a.email, status: a.status, syncAllDay: a.sync_allday, canImport: a.can_import, lastSyncAt: a.last_sync_at, lastError: a.last_error }
      : null,
  });
});

const credsSchema = z.object({ clientId: z.string().trim().min(10).max(300), clientSecret: z.string().trim().min(8).max(300) });

/** O dono cola aqui as credenciais criadas no Google Cloud (ficam criptografadas no banco). */
googleRouter.post('/credentials', requireAuth, async (req, res) => {
  if (!(await isOwner(userId(req)))) throw new HttpError(403, 'Somente o dono da instalação pode configurar o Google.', 'forbidden');
  const { clientId, clientSecret } = credsSchema.parse(req.body);
  await saveCredentials(clientId, clientSecret);
  res.json({ ok: true });
});

googleRouter.post('/connect', requireAuth, async (req, res) => {
  const creds = await getCredentials();
  if (!creds) throw new HttpError(400, 'Configure primeiro o Client ID e o Client Secret do Google.', 'google_not_configured');
  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: redirectUri(origin(req)),
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state: signState(userId(req)),
  });
  res.json({ url: `${googleUrls().auth}?${params}` });
});

/** Retorno do Google (navegação de topo, então o cookie de sessão acompanha). */
googleRouter.get('/callback', async (req, res) => {
  const back = (q: string) => res.redirect(`/configuracoes?${q}`);
  try {
    if (!req.user) return res.redirect('/');
    if (typeof req.query.error === 'string') return back(`google=erro&msg=${encodeURIComponent(req.query.error === 'access_denied' ? 'Acesso negado no Google.' : req.query.error)}`);
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code || !checkState(state, req.user.id)) return back('google=erro&msg=' + encodeURIComponent('Pedido inválido ou expirado. Tente conectar novamente.'));

    const tokens = await exchangeCode(code, redirectUri(origin(req)));
    if (!tokens.refresh_token) {
      return back('google=erro&msg=' + encodeURIComponent('O Google não enviou a autorização permanente. Remova o acesso do MyDay em myaccount.google.com/permissions e tente de novo.'));
    }
    // o Google permite desmarcar permissões na tela de autorização
    if (tokens.scope && !tokens.scope.includes(SCOPE_APP)) {
      return back('google=erro&msg=' + encodeURIComponent('Você não marcou a permissão do Google Calendar. Tente de novo e deixe marcada a caixa “Ver e editar calendários secundários que você criou com este app”.'));
    }
    const uid = req.user.id;
    const settings = await getSettings(uid);
    const existing = await query('SELECT calendar_id FROM google_accounts WHERE user_id = $1', [uid]);
    let calendarId = existing.rows[0]?.calendar_id as string | undefined;
    if (calendarId) {
      const check = await gcal(tokens.access_token, 'GET', `/calendars/${encodeURIComponent(calendarId)}`);
      if (check.status !== 200) calendarId = undefined;
    }
    if (!calendarId) {
      const c = await gcal(tokens.access_token, 'POST', '/calendars', { summary: 'MyDay', description: 'Compromissos do app MyDay', timeZone: settings.timezone });
      if (c.status >= 300) {
        const m = String(c.json?.error?.message ?? '');
        if (/has not been used|is disabled/i.test(m)) throw new GoogleError(c.status, 'A Google Calendar API ainda não está ativada neste projeto (ou ainda está propagando). Ative em APIs e serviços > Biblioteca, espere 1–2 minutos e tente de novo.');
        if (/insufficient authentication scopes/i.test(m)) throw new GoogleError(c.status, 'Faltou a permissão do Google Calendar. Tente de novo e marque a caixa de permissão do calendário na tela do Google.');
        throw new GoogleError(c.status, m || 'Não foi possível criar o calendário MyDay.');
      }
      calendarId = c.json.id as string;
      await query('DELETE FROM google_event_map WHERE user_id = $1', [uid]);
    }
    await query(
      `INSERT INTO google_accounts (user_id, email, refresh_token_enc, calendar_id, status, sync_dirty, can_import)
       VALUES ($1, $2, $3, $4, 'ok', true, $5)
       ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, refresh_token_enc = EXCLUDED.refresh_token_enc,
         calendar_id = EXCLUDED.calendar_id, status = 'ok', last_error = NULL, sync_dirty = true, can_import = EXCLUDED.can_import`,
      [uid, emailFromIdToken(tokens.id_token) ?? null, encrypt(tokens.refresh_token), calendarId, !!tokens.scope?.includes(SCOPE_READ)],
    );
    forgetToken(uid);
    await syncUser(uid); // envia tudo agora; o que sobrar (muitos eventos) segue no agendador
    back('google=ok');
  } catch (err: any) {
    console.error('[google] callback', err?.message ?? err);
    back('google=erro&msg=' + encodeURIComponent(String(err?.message ?? 'Falha ao conectar').slice(0, 200)));
  }
});

googleRouter.post('/sync', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT 1 FROM google_accounts WHERE user_id = $1', [userId(req)]);
  if (!rows[0]) throw new HttpError(400, 'Google Calendar não está conectado.', 'not_connected');
  await query(`UPDATE google_accounts SET sync_dirty = true WHERE user_id = $1`, [userId(req)]);
  res.json({ result: await syncUser(userId(req)) });
});

googleRouter.patch('/settings', requireAuth, async (req, res) => {
  const { syncAllDay } = z.object({ syncAllDay: z.boolean() }).parse(req.body);
  const r = await query('UPDATE google_accounts SET sync_allday = $2, sync_dirty = true WHERE user_id = $1 RETURNING 1', [userId(req), syncAllDay]);
  if (!r.rowCount) throw new HttpError(400, 'Google Calendar não está conectado.', 'not_connected');
  await scheduleSync(userId(req));
  res.json({ ok: true });
});

googleRouter.post('/disconnect', requireAuth, async (req, res) => {
  const { deleteCalendar } = z.object({ deleteCalendar: z.boolean().default(false) }).parse(req.body ?? {});
  const uid = userId(req);
  const { rows } = await query('SELECT refresh_token_enc, calendar_id FROM google_accounts WHERE user_id = $1', [uid]);
  const a = rows[0];
  if (a) {
    if (deleteCalendar) {
      try {
        const { accessTokenFor } = await import('../google/client.js');
        const token = await accessTokenFor(uid, a.refresh_token_enc);
        await gcal(token, 'DELETE', `/calendars/${encodeURIComponent(a.calendar_id)}`);
      } catch (e) {
        console.warn('[google] não foi possível apagar o calendário', (e as Error).message);
      }
    }
    await revokeToken(a.refresh_token_enc);
    forgetToken(uid);
    await query('DELETE FROM google_accounts WHERE user_id = $1', [uid]);
    await query('DELETE FROM google_event_map WHERE user_id = $1', [uid]);
  }
  res.json({ ok: true });
});

/** Calendários do Google que podem ser importados (exige a permissão de leitura). */
googleRouter.get('/calendars', requireAuth, async (req, res) => {
  try {
    res.json({ calendars: await listCalendars(userId(req)) });
  } catch (e) {
    if (e instanceof GoogleError) throw new HttpError(e.status === 403 || e.status === 400 ? e.status : 502, e.message, 'google_error');
    throw e;
  }
});

const importSchema = z.object({ calendarIds: z.array(z.string().min(1).max(300)).min(1, 'Escolha ao menos um calendário.').max(20) });

googleRouter.post('/import', requireAuth, async (req, res) => {
  const { calendarIds } = importSchema.parse(req.body);
  try {
    res.json({ result: await importFromGoogle(userId(req), calendarIds) });
  } catch (e) {
    if (e instanceof GoogleError) throw new HttpError(e.status === 403 || e.status === 400 ? e.status : 502, e.message, 'google_error');
    throw e;
  }
});
