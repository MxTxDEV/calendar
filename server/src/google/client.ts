import { config } from '../config.js';
import { query } from '../db/pool.js';
import { decrypt, encrypt } from '../lib/crypto.js';

export const SCOPE_APP = 'https://www.googleapis.com/auth/calendar.app.created';
export const SCOPE_READ = 'https://www.googleapis.com/auth/calendar.readonly';
export const SCOPES = ['openid', 'email', SCOPE_APP, SCOPE_READ];

const urls = () => ({
  auth: process.env.GOOGLE_AUTH_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth',
  token: process.env.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token',
  revoke: process.env.GOOGLE_REVOKE_URL ?? 'https://oauth2.googleapis.com/revoke',
  api: process.env.GOOGLE_API_BASE ?? 'https://www.googleapis.com/calendar/v3',
});
export const googleUrls = urls;

export class GoogleError extends Error {
  constructor(public status: number, message: string, public reauth = false) {
    super(message);
  }
}

/** Credenciais OAuth: variáveis de ambiente ou as salvas pelo dono no app. */
export async function getCredentials(): Promise<{ clientId: string; clientSecret: string } | null> {
  if (config.google.clientId && config.google.clientSecret) return { clientId: config.google.clientId, clientSecret: config.google.clientSecret };
  const { rows } = await query(`SELECT key, value FROM app_config WHERE key IN ('google_client_id', 'google_client_secret')`);
  const m = new Map(rows.map((r: any) => [r.key, r.value as string]));
  if (!m.get('google_client_id') || !m.get('google_client_secret')) return null;
  try {
    return { clientId: m.get('google_client_id')!, clientSecret: decrypt(m.get('google_client_secret')!) };
  } catch {
    return null;
  }
}

export async function saveCredentials(clientId: string, clientSecret: string) {
  await query(
    `INSERT INTO app_config (key, value) VALUES ('google_client_id', $1), ('google_client_secret', $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [clientId, encrypt(clientSecret)],
  );
}

export function redirectUri(origin: string) {
  const base = config.appUrl && !/localhost|127\.0\.0\.1/.test(config.appUrl) ? config.appUrl : origin;
  return `${base.replace(/\/$/, '')}/api/google/callback`;
}

export interface TokenResponse { access_token: string; refresh_token?: string; id_token?: string; scope?: string; expires_in: number }

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const creds = await getCredentials();
  if (!creds) throw new GoogleError(400, 'Credenciais do Google não configuradas.');
  const res = await fetch(urls().token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: creds.clientId, client_secret: creds.clientSecret, ...params }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reauth = json.error === 'invalid_grant';
    throw new GoogleError(res.status, `${json.error ?? 'erro'}: ${json.error_description ?? res.statusText}`, reauth);
  }
  return json;
}

export const exchangeCode = (code: string, redirect: string) => tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirect });

const tokenCache = new Map<string, { token: string; exp: number }>();
export async function accessTokenFor(userId: string, refreshEnc: string) {
  const hit = tokenCache.get(userId);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(refreshEnc) });
  tokenCache.set(userId, { token: t.access_token, exp: Date.now() + t.expires_in * 1000 });
  return t.access_token;
}
export const forgetToken = (userId: string) => tokenCache.delete(userId);

export async function gcal(token: string, method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(`${urls().api}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: any = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  return { status: res.status, json };
}

export async function revokeToken(refreshEnc: string) {
  try {
    await fetch(urls().revoke, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: decrypt(refreshEnc) }) });
  } catch { /* melhor esforço */ }
}

/** E-mail contido no id_token (recebido diretamente do Google por TLS). */
export function emailFromIdToken(idToken?: string) {
  try {
    return JSON.parse(Buffer.from(idToken!.split('.')[1], 'base64url').toString()).email as string | undefined;
  } catch {
    return undefined;
  }
}
