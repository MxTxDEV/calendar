import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { PlacesError, searchPlaces } from '../google/places.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { HttpError, notFound } from '../lib/errors.js';
import { analyzeHtml, classifyWebsite, cityOf, isMobileBR, scoreLead } from '../lib/prospect.js';
import { BlockedHostError, fetchPage } from '../lib/safe-fetch.js';
import { nowIn } from '../lib/time.js';
import { userId } from '../middleware/auth.js';
import { getSettings } from './settings.js';
import { config } from '../config.js';

export const prospectRouter = Router();

/* ------------------------------------------------------------------ */
/* Chave da API do Google Maps (Places) e trava de uso                  */
/* ------------------------------------------------------------------ */
async function getKey(): Promise<string | null> {
  if (process.env.GOOGLE_PLACES_API_KEY) return process.env.GOOGLE_PLACES_API_KEY;
  const { rows } = await query(`SELECT value FROM app_config WHERE key = 'places_api_key'`);
  if (!rows[0]) return null;
  try { return decrypt(rows[0].value); } catch { return null; }
}

async function isOwner(uid: string) {
  const { rows } = await query('SELECT id FROM users ORDER BY created_at LIMIT 1');
  return rows[0]?.id === uid;
}

const month = () => new Date().toISOString().slice(0, 7);

async function usage(uid: string) {
  const { rows } = await query('SELECT requests FROM prospect_usage WHERE user_id = $1 AND month = $2', [uid, month()]);
  return rows[0]?.requests ?? 0;
}

interface PSettings { myName: string; myCompany: string; offer: string; price: string; portfolio: string; monthlyCap: number; dailyLimit: number }

async function getPSettings(uid: string): Promise<PSettings> {
  const { rows } = await query(
    `INSERT INTO prospect_settings (user_id) VALUES ($1) ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
     RETURNING my_name, my_company, offer, price, portfolio, monthly_cap, daily_limit`,
    [uid],
  );
  const r = rows[0];
  return { myName: r.my_name, myCompany: r.my_company, offer: r.offer, price: r.price, portfolio: r.portfolio, monthlyCap: r.monthly_cap, dailyLimit: r.daily_limit };
}

prospectRouter.get('/status', async (req, res) => {
  const uid = userId(req);
  const settings = await getPSettings(uid);
  res.json({ configured: !!(await getKey()), owner: await isOwner(uid), usage: { used: await usage(uid), cap: settings.monthlyCap }, settings });
});

prospectRouter.post('/key', async (req, res) => {
  if (!(await isOwner(userId(req)))) throw new HttpError(403, 'Somente o dono da instalação pode configurar a chave.', 'forbidden');
  const { apiKey } = z.object({ apiKey: z.string().trim().min(20, 'Chave muito curta.').max(200) }).parse(req.body);
  await query(`INSERT INTO app_config (key, value) VALUES ('places_api_key', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [encrypt(apiKey)]);
  res.json({ ok: true });
});

prospectRouter.delete('/key', async (req, res) => {
  if (!(await isOwner(userId(req)))) throw new HttpError(403, 'Somente o dono da instalação pode remover a chave.', 'forbidden');
  await query(`DELETE FROM app_config WHERE key = 'places_api_key'`);
  res.json({ ok: true });
});

const settingsSchema = z.object({
  myName: z.string().trim().max(80), myCompany: z.string().trim().max(80), offer: z.string().trim().max(500), price: z.string().trim().max(80),
  portfolio: z.string().trim().max(300), monthlyCap: z.number().int().min(1).max(5000), dailyLimit: z.number().int().min(1).max(500),
}).partial();

prospectRouter.put('/settings', async (req, res) => {
  const uid = userId(req);
  const b = settingsSchema.parse(req.body);
  await getPSettings(uid);
  const map: Record<string, string> = { myName: 'my_name', myCompany: 'my_company', offer: 'offer', price: 'price', portfolio: 'portfolio', monthlyCap: 'monthly_cap', dailyLimit: 'daily_limit' };
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of Object.entries(map)) if ((b as any)[k] !== undefined) { vals.push((b as any)[k]); sets.push(`${col} = $${vals.length + 1}`); }
  if (sets.length) await query(`UPDATE prospect_settings SET ${sets.join(', ')}, updated_at = now() WHERE user_id = $1`, [uid, ...vals]);
  res.json({ settings: await getPSettings(uid) });
});

/* ------------------------------------------------------------------ */
/* Pesquisa                                                            */
/* ------------------------------------------------------------------ */
const searchSchema = z
  .object({
    query: z.string().trim().min(2, 'Diga o que procurar (ex.: restaurantes).').max(80),
    locationText: z.string().trim().max(120).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    radiusKm: z.number().min(1).max(50).default(5),
    maxResults: z.union([z.literal(20), z.literal(40), z.literal(60)]).default(20),
  })
  .refine((v) => v.locationText || (v.lat !== undefined && v.lng !== undefined), { message: 'Informe a cidade/bairro ou use sua localização.', path: ['locationText'] });

prospectRouter.post('/search', async (req, res) => {
  const uid = userId(req);
  const b = searchSchema.parse(req.body);
  const key = await getKey();
  if (!key) throw new HttpError(400, 'Configure a chave do Google Maps antes de pesquisar.', 'not_configured');
  const settings = await getPSettings(uid);
  const used = await usage(uid);
  const need = Math.ceil(b.maxResults / 20);
  if (used + need > settings.monthlyCap) {
    throw new HttpError(429, `Limite mensal de ${settings.monthlyCap} consultas atingido (${used} usadas). Aumente o limite em Mensagens > Minhas informações se quiser.`, 'cap_reached');
  }
  const hasCoords = b.lat !== undefined && b.lng !== undefined;
  const textQuery = hasCoords && !b.locationText ? b.query : `${b.query} em ${b.locationText}`;
  try {
    const { places, requests } = await searchPlaces(key, { textQuery, lat: b.lat, lng: b.lng, radiusM: b.radiusKm * 1000, maxResults: b.maxResults });
    await query(
      `INSERT INTO prospect_usage (user_id, month, requests) VALUES ($1, $2, $3) ON CONFLICT (user_id, month) DO UPDATE SET requests = prospect_usage.requests + EXCLUDED.requests`,
      [uid, month(), requests],
    );
    const ids = places.map((p) => p.placeId);
    const saved = ids.length ? (await query('SELECT place_id, id, status FROM prospect_leads WHERE user_id = $1 AND place_id = ANY($2)', [uid, ids])).rows : [];
    const byId = new Map(saved.map((r: any) => [r.place_id, r]));
    const results = places
      .map((p) => ({ ...p, leadId: byId.get(p.placeId)?.id ?? null, leadStatus: byId.get(p.placeId)?.status ?? null }))
      .sort((a, b2) => b2.score - a.score);
    res.json({
      results,
      summary: {
        total: results.length,
        noSite: results.filter((r) => r.websiteKind === 'none' || r.websiteKind === 'social').length,
        withSite: results.filter((r) => r.websiteKind === 'basic' || r.websiteKind === 'site').length,
      },
      usage: { used: used + requests, cap: settings.monthlyCap },
    });
  } catch (e) {
    if (e instanceof PlacesError) throw new HttpError(e.status === 403 || e.status === 400 || e.status === 429 ? e.status : 502, e.message, 'places_error');
    throw e;
  }
});

/* ------------------------------------------------------------------ */
/* Leads                                                               */
/* ------------------------------------------------------------------ */
const leadCols = `id, place_id AS "placeId", name, address, city, state, category, segment, phone, phone_intl AS "phoneIntl", whatsapp_capable AS "whatsappCapable",
  website, website_kind AS "websiteKind", rating, reviews, maps_url AS "mapsUrl", lat, lng, score, status, notes,
  last_contacted_at AS "lastContactedAt", contact_count AS "contactCount", site_analysis AS "siteAnalysis", client_id AS "clientId", created_at AS "createdAt"`;

const STATUSES = ['new', 'contacted', 'replied', 'meeting', 'won', 'lost', 'optout'] as const;

prospectRouter.get('/leads', async (req, res) => {
  const { rows } = await query(`SELECT ${leadCols} FROM prospect_leads WHERE user_id = $1 ORDER BY score DESC, created_at DESC LIMIT 2000`, [userId(req)]);
  res.json({ leads: rows });
});

const placeSchema = z.object({
  placeId: z.string().min(1).max(200), name: z.string().min(1).max(200), address: z.string().max(400).nullable().optional(),
  category: z.string().max(120).nullable().optional(), phone: z.string().max(40).nullable().optional(), phoneIntl: z.string().max(40).nullable().optional(),
  website: z.string().max(500).nullable().optional(), rating: z.number().min(0).max(5).nullable().optional(), reviews: z.number().int().min(0).nullable().optional(),
  mapsUrl: z.string().max(500).nullable().optional(), lat: z.number().nullable().optional(), lng: z.number().nullable().optional(),
});

prospectRouter.post('/leads', async (req, res) => {
  const uid = userId(req);
  const b = z.object({ segment: z.string().trim().max(80).optional(), places: z.array(placeSchema).min(1).max(100) }).parse(req.body);
  const ids: string[] = [];
  for (const p of b.places) {
    // classificação e nota são recalculadas aqui, sem confiar no que veio do navegador
    const kind = classifyWebsite(p.website);
    const phone = p.phone ?? null;
    const { city, state } = cityOf(p.address);
    const r = await query(
      `INSERT INTO prospect_leads (user_id, place_id, name, address, city, state, category, segment, phone, phone_intl, whatsapp_capable, website, website_kind, rating, reviews, maps_url, lat, lng, score)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       ON CONFLICT (user_id, place_id) DO UPDATE SET name = EXCLUDED.name, address = EXCLUDED.address, phone = EXCLUDED.phone, phone_intl = EXCLUDED.phone_intl,
         whatsapp_capable = EXCLUDED.whatsapp_capable, website = EXCLUDED.website, website_kind = EXCLUDED.website_kind, rating = EXCLUDED.rating,
         reviews = EXCLUDED.reviews, score = EXCLUDED.score, updated_at = now()
       RETURNING id`,
      [uid, p.placeId, p.name, p.address ?? null, city, state, p.category ?? null, b.segment ?? null, phone, p.phoneIntl ?? null, isMobileBR(phone ?? p.phoneIntl), p.website ?? null, kind,
        p.rating ?? null, p.reviews ?? null, p.mapsUrl ?? null, p.lat ?? null, p.lng ?? null, scoreLead({ websiteKind: kind, phone: phone ?? p.phoneIntl ?? null, rating: p.rating ?? null, reviews: p.reviews ?? null })],
    );
    ids.push(r.rows[0].id);
  }
  const { rows } = await query(`SELECT ${leadCols} FROM prospect_leads WHERE user_id = $1 AND id = ANY($2) ORDER BY score DESC`, [uid, ids]);
  res.status(201).json({ leads: rows });
});

const leadPatch = z.object({
  status: z.enum(STATUSES), notes: z.string().max(5000), name: z.string().trim().min(1).max(200), phone: z.string().trim().max(40).nullable(),
}).partial();

prospectRouter.patch('/leads/:id', async (req, res) => {
  const uid = userId(req);
  const b = leadPatch.parse(req.body);
  const map: Record<string, string> = { status: 'status', notes: 'notes', name: 'name', phone: 'phone' };
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of Object.entries(map)) if ((b as any)[k] !== undefined) { vals.push((b as any)[k]); sets.push(`${col} = $${vals.length + 2}`); }
  if (b.phone !== undefined) { vals.push(isMobileBR(b.phone)); sets.push(`whatsapp_capable = $${vals.length + 2}`); }
  if (sets.length) {
    const r = await query(`UPDATE prospect_leads SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING id`, [req.params.id, uid, ...vals]);
    if (!r.rowCount) throw notFound('Lead');
  }
  const { rows } = await query(`SELECT ${leadCols} FROM prospect_leads WHERE id = $1 AND user_id = $2`, [req.params.id, uid]);
  if (!rows[0]) throw notFound('Lead');
  res.json({ lead: rows[0] });
});

prospectRouter.delete('/leads/:id', async (req, res) => {
  const r = await query('DELETE FROM prospect_leads WHERE id = $1 AND user_id = $2', [req.params.id, userId(req)]);
  if (!r.rowCount) throw notFound('Lead');
  res.json({ ok: true });
});

/** Transforma o lead em cliente (módulo Financeiro) e marca como fechado. */
prospectRouter.post('/leads/:id/convert', async (req, res) => {
  const uid = userId(req);
  const { rows } = await query('SELECT name, phone, address, website, client_id FROM prospect_leads WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
  const l = rows[0];
  if (!l) throw notFound('Lead');
  if (l.client_id) {
    const exists = await query('SELECT 1 FROM clients WHERE id = $1 AND user_id = $2', [l.client_id, uid]);
    if (exists.rowCount) { res.json({ clientId: l.client_id, created: false }); return; }
  }
  const c = await query(
    `INSERT INTO clients (user_id, name, phone, notes) VALUES ($1, $2, $3, $4) RETURNING id`,
    [uid, l.name, l.phone, `Origem: prospecção (Google Maps)${l.address ? `\n${l.address}` : ''}${l.website ? `\nSite: ${l.website}` : ''}`],
  );
  await query(`UPDATE prospect_leads SET client_id = $3, status = 'won', updated_at = now() WHERE id = $1 AND user_id = $2`, [req.params.id, uid, c.rows[0].id]);
  res.status(201).json({ clientId: c.rows[0].id, created: true });
});

/** Analisa o site do lead para sugerir argumentos de venda (busca protegida contra SSRF). */
prospectRouter.post('/leads/:id/analyze', async (req, res) => {
  const uid = userId(req);
  const { rows } = await query('SELECT website, website_kind FROM prospect_leads WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
  const l = rows[0];
  if (!l) throw notFound('Lead');
  if (!l.website) throw new HttpError(400, 'Este lead não tem site para analisar.', 'no_website');
  let analysis: any;
  try {
    const page = await fetchPage(l.website);
    analysis = analyzeHtml(page.body, page.url, page.status, page.ms);
  } catch (e) {
    const blocked = e instanceof BlockedHostError;
    analysis = {
      url: l.website, status: 0, https: l.website.startsWith('https://'), ms: 0, title: null, mobileReady: false, whatsapp: false, copyrightYear: null, platform: null,
      hints: [blocked ? 'endereço do site não pôde ser analisado' : 'não foi possível abrir o site (fora do ar ou muito lento)'],
      error: blocked ? 'blocked' : 'unreachable',
    };
  }
  await query('UPDATE prospect_leads SET site_analysis = $3, updated_at = now() WHERE id = $1 AND user_id = $2', [req.params.id, uid, JSON.stringify(analysis)]);
  res.json({ analysis });
});

/* ------------------------------------------------------------------ */
/* Modelos de mensagem                                                 */
/* ------------------------------------------------------------------ */
const OPTOUT = '\n\nSe preferir não receber mensagens, é só responder SAIR.';
const DEFAULT_TEMPLATES: { name: string; kind: string; body: string }[] = [
  {
    name: 'Sem site — oferta de site profissional', kind: 'no_site',
    body: `{saudacao}! Aqui é {assinatura}. Vi a {nome} no Google e notei que vocês ainda não têm um site próprio. Hoje muita gente pesquisa no Google antes de escolher onde comprar ou contratar — um site profissional ajuda a {nome} a aparecer melhor e a receber mais contatos. {oferta} Posso te mostrar um exemplo rápido, sem compromisso? {portfolio}${OPTOUT}`,
  },
  {
    name: 'Só Instagram/Facebook — site próprio', kind: 'social',
    body: `{saudacao}! Aqui é {assinatura}. Vi o perfil da {nome} na internet e achei o trabalho bem legal! Percebi que vocês divulgam só pelas redes sociais. Um site próprio deixa a empresa mais profissional, aparece no Google e não depende do algoritmo. {oferta} Quer que eu te mande uma ideia de como ficaria? {portfolio}${OPTOUT}`,
  },
  {
    name: 'Já tem site — melhorias', kind: 'site',
    body: `{saudacao}! Aqui é {assinatura}. Dei uma olhada no site da {nome} ({site}) e vi pontos que podem trazer mais clientes: {dicas}. {oferta} Se fizer sentido, te mando um diagnóstico rápido e gratuito. {portfolio}${OPTOUT}`,
  },
  {
    name: 'Seguimento (2º contato)', kind: 'followup',
    body: `{saudacao}! Aqui é {assinatura}, tudo bem? Passando para saber se você viu minha mensagem sobre o site da {nome}. Fico à disposição para tirar qualquer dúvida e mostrar como funciona.${OPTOUT}`,
  },
];

prospectRouter.get('/templates', async (req, res) => {
  const uid = userId(req);
  let { rows } = await query('SELECT id, name, kind, body, position FROM prospect_templates WHERE user_id = $1 ORDER BY position, created_at', [uid]);
  if (!rows.length) {
    for (const [i, t] of DEFAULT_TEMPLATES.entries()) await query('INSERT INTO prospect_templates (user_id, name, kind, body, position) VALUES ($1,$2,$3,$4,$5)', [uid, t.name, t.kind, t.body, i]);
    rows = (await query('SELECT id, name, kind, body, position FROM prospect_templates WHERE user_id = $1 ORDER BY position, created_at', [uid])).rows;
  }
  res.json({ templates: rows });
});

const templateSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome ao modelo.').max(120),
  kind: z.enum(['no_site', 'social', 'site', 'followup', 'custom']).default('custom'),
  body: z.string().trim().min(5, 'Escreva a mensagem.').max(2000),
});

prospectRouter.post('/templates', async (req, res) => {
  const b = templateSchema.parse(req.body);
  const { rows } = await query(
    `INSERT INTO prospect_templates (user_id, name, kind, body, position)
     VALUES ($1,$2,$3,$4,(SELECT coalesce(max(position) + 1, 0) FROM prospect_templates WHERE user_id = $1)) RETURNING id, name, kind, body, position`,
    [userId(req), b.name, b.kind, b.body],
  );
  res.status(201).json({ template: rows[0] });
});

prospectRouter.put('/templates/:id', async (req, res) => {
  const b = templateSchema.parse(req.body);
  const { rows } = await query('UPDATE prospect_templates SET name = $3, kind = $4, body = $5 WHERE id = $1 AND user_id = $2 RETURNING id, name, kind, body, position', [req.params.id, userId(req), b.name, b.kind, b.body]);
  if (!rows[0]) throw notFound('Modelo');
  res.json({ template: rows[0] });
});

prospectRouter.delete('/templates/:id', async (req, res) => {
  const r = await query('DELETE FROM prospect_templates WHERE id = $1 AND user_id = $2', [req.params.id, userId(req)]);
  if (!r.rowCount) throw notFound('Modelo');
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Envios (registro do que foi aberto/enviado)                          */
/* ------------------------------------------------------------------ */
async function messageStats(uid: string) {
  const tz = (await getSettings(uid)).timezone;
  const start = nowIn(tz).startOf('day');
  const dayStart = start.toUTC().toISO()!;
  const weekStart = start.minus({ days: 6 }).toUTC().toISO()!;
  const { rows } = await query(
    `SELECT count(*) FILTER (WHERE sent_at >= $2)::int AS today, count(*) FILTER (WHERE sent_at >= $3)::int AS week FROM prospect_messages WHERE user_id = $1`,
    [uid, dayStart, weekStart],
  );
  return { today: rows[0].today as number, week: rows[0].week as number, dailyLimit: (await getPSettings(uid)).dailyLimit };
}

prospectRouter.get('/messages/stats', async (req, res) => res.json(await messageStats(userId(req))));

prospectRouter.post('/messages', async (req, res) => {
  const uid = userId(req);
  const b = z.object({
    leadId: z.string().uuid(), templateId: z.string().uuid().nullable().optional(), channel: z.enum(['whatsapp', 'sms', 'email', 'copy']).default('whatsapp'),
    body: z.string().trim().min(1).max(3000),
  }).parse(req.body);
  const lead = await query('SELECT id FROM prospect_leads WHERE id = $1 AND user_id = $2', [b.leadId, uid]);
  if (!lead.rowCount) throw notFound('Lead');
  await query('INSERT INTO prospect_messages (user_id, lead_id, template_id, channel, body) VALUES ($1,$2,$3,$4,$5)', [uid, b.leadId, b.templateId ?? null, b.channel, b.body]);
  await query(
    `UPDATE prospect_leads SET last_contacted_at = now(), contact_count = contact_count + 1, status = CASE WHEN status = 'new' THEN 'contacted' ELSE status END, updated_at = now()
      WHERE id = $1 AND user_id = $2`,
    [b.leadId, uid],
  );
  res.status(201).json({ stats: await messageStats(uid) });
});

prospectRouter.get('/leads/:id/messages', async (req, res) => {
  const { rows } = await query(
    `SELECT id, channel, body, sent_at AS "sentAt" FROM prospect_messages WHERE lead_id = $1 AND user_id = $2 ORDER BY sent_at DESC LIMIT 20`,
    [req.params.id, userId(req)],
  );
  res.json({ messages: rows });
});

void DateTime; void config;
