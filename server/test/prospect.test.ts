import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool, query } from '../src/db/pool.js';
import { toResult } from '../src/google/places.js';
import { analyzeHtml, cityOf, classifyWebsite, isMobileBR, phoneDigits, scoreLabel, scoreLead } from '../src/lib/prospect.js';
import { BlockedHostError, fetchPage, isPrivateIp } from '../src/lib/safe-fetch.js';
import { newUser } from './helpers.js';

const PLACES = [
  { id: 'p1', displayName: { text: 'Padaria Sem Site' }, formattedAddress: 'Rua A, 10 - Centro, Campinas - SP, 13000-000, Brasil', nationalPhoneNumber: '(19) 91234-5678', internationalPhoneNumber: '+55 19 91234-5678', rating: 4.6, userRatingCount: 120, googleMapsUri: 'https://maps.google.com/?cid=1', location: { latitude: -22.9, longitude: -47.06 }, businessStatus: 'OPERATIONAL', primaryTypeDisplayName: { text: 'Padaria' } },
  { id: 'p2', displayName: { text: 'Studio Insta' }, formattedAddress: 'Rua B, 20 - Cambuí, Campinas - SP, Brasil', nationalPhoneNumber: '(19) 99876-5432', websiteUri: 'https://www.instagram.com/studioinsta', rating: 4.8, userRatingCount: 60, businessStatus: 'OPERATIONAL' },
  { id: 'p3', displayName: { text: 'Clínica Moderna' }, formattedAddress: 'Av. C, 30 - Taquaral, Campinas - SP, Brasil', nationalPhoneNumber: '(19) 3333-1111', websiteUri: 'https://clinicamoderna.com.br', rating: 4.9, userRatingCount: 300, businessStatus: 'OPERATIONAL' },
  { id: 'p4', displayName: { text: 'Loja Fechada' }, formattedAddress: 'Rua D - Campinas - SP', businessStatus: 'CLOSED_PERMANENTLY' },
  { id: 'p5', displayName: { text: 'Pizza Grátis' }, formattedAddress: 'Rua E, 50 - Barão, Campinas - SP, Brasil', nationalPhoneNumber: '(19) 3333-4444', websiteUri: 'https://pizza.business.site/', rating: 4.1, userRatingCount: 20, businessStatus: 'OPERATIONAL' },
];

let server: http.Server;
const calls: { headers: http.IncomingHttpHeaders; body: any }[] = [];
let failWith = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
      calls.push({ headers: req.headers, body });
      res.setHeader('content-type', 'application/json');
      if (failWith) { res.statusCode = failWith; return res.end(JSON.stringify({ error: { message: 'Places API (New) has not been used in project 1 before or it is disabled.' } })); }
      const page2 = body.pageToken === 'p2';
      res.end(JSON.stringify(page2 ? { places: [PLACES[2], PLACES[4]] } : { places: [PLACES[0], PLACES[1], PLACES[3]], nextPageToken: 'p2' }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.GOOGLE_PLACES_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  process.env.GOOGLE_PLACES_API_KEY = 'chave-de-teste-places-1234567890';
});
afterAll(async () => { server.close(); await pool.end(); });

describe('regras de prospecção', () => {
  it('classifica o site: nenhum, só rede social, site básico e site de verdade', () => {
    expect(classifyWebsite(null)).toBe('none');
    expect(classifyWebsite('')).toBe('none');
    expect(classifyWebsite('https://www.instagram.com/loja')).toBe('social');
    expect(classifyWebsite('https://linktr.ee/loja')).toBe('social');
    expect(classifyWebsite('https://wa.me/5511999999999')).toBe('social');
    expect(classifyWebsite('https://pizza.business.site')).toBe('basic');
    expect(classifyWebsite('https://minhaloja.wixsite.com/home')).toBe('basic');
    expect(classifyWebsite('https://clinicamoderna.com.br')).toBe('site');
    expect(classifyWebsite('clinica.com.br')).toBe('site');
  });

  it('celular aceita WhatsApp, fixo não', () => {
    expect(isMobileBR('(19) 91234-5678')).toBe(true);
    expect(isMobileBR('+55 19 91234-5678')).toBe(true);
    expect(isMobileBR('(19) 3333-4444')).toBe(false);
    expect(isMobileBR(null)).toBe(false);
    expect(phoneDigits('+55 (19) 91234-5678')).toBe('19912345678');
  });

  it('nota de oportunidade: sem site com celular e boa reputação é "quente"', () => {
    const hot = scoreLead({ websiteKind: 'none', phone: '(19) 91234-5678', rating: 4.6, reviews: 120 });
    const social = scoreLead({ websiteKind: 'social', phone: '(19) 99876-5432', rating: 4.8, reviews: 60 });
    const site = scoreLead({ websiteKind: 'site', phone: '(19) 3333-1111', rating: 4.9, reviews: 300 });
    const noPhone = scoreLead({ websiteKind: 'none', phone: null, rating: 4.6, reviews: 120 });
    expect(hot).toBeGreaterThan(social);
    expect(social).toBeGreaterThan(site);
    expect(hot).toBeGreaterThan(noPhone);
    expect(scoreLabel(hot)).toBe('hot');
    expect(scoreLabel(site)).not.toBe('hot');
    expect(hot).toBeLessThanOrEqual(100);
  });

  it('cidade e estado a partir do endereço; ignora empresas fechadas', () => {
    expect(cityOf('Rua A, 10 - Centro, Campinas - SP, 13000-000, Brasil')).toEqual({ city: 'Campinas', state: 'SP' });
    expect(cityOf(null)).toEqual({ city: null, state: null });
    expect(toResult(PLACES[3])).toBeNull();
    expect(toResult(PLACES[0])).toMatchObject({ name: 'Padaria Sem Site', websiteKind: 'none', whatsappCapable: true, city: 'Campinas' });
  });

  it('analisa o HTML de um site e gera argumentos de venda', () => {
    const html = '<html><head><title>Clínica Antiga</title></head><body><footer>© 2018 Clínica</footer><script src="/wp-content/x.js"></script></body></html>';
    const a = analyzeHtml(html, 'http://clinica.com.br/', 200, 4200, 2026);
    expect(a).toMatchObject({ https: false, mobileReady: false, whatsapp: false, copyrightYear: 2018, platform: 'WordPress', title: 'Clínica Antiga' });
    expect(a.hints.join(' ')).toMatch(/HTTPS/);
    expect(a.hints.join(' ')).toMatch(/celular/);
    expect(a.hints.join(' ')).toMatch(/WhatsApp/);
    expect(a.hints.join(' ')).toMatch(/2018/);
    expect(a.hints.join(' ')).toMatch(/4,2 s/);
    const good = analyzeHtml('<head><meta name="viewport" content="width=device-width"></head><a href="https://wa.me/5511">zap</a> © 2026', 'https://ok.com.br', 200, 500, 2026);
    expect(good.hints).toHaveLength(1);
    expect(good.hints[0]).toMatch(/boa forma/);
  });
});

describe('proteção contra acesso a redes internas (SSRF)', () => {
  it('reconhece endereços privados', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '172.31.255.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '224.0.0.1']) expect(isPrivateIp(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '177.10.20.30', '172.32.0.1', '2606:4700:4700::1111']) expect(isPrivateIp(ip), ip).toBe(false);
  });

  it('recusa buscar páginas em endereços internos', async () => {
    await expect(fetchPage('http://127.0.0.1:9/')).rejects.toBeInstanceOf(BlockedHostError);
    await expect(fetchPage('http://169.254.169.254/latest/meta-data/')).rejects.toBeInstanceOf(BlockedHostError);
    await expect(fetchPage('http://[::1]/')).rejects.toBeInstanceOf(BlockedHostError);
    await expect(fetchPage('http://localhost/')).rejects.toBeInstanceOf(BlockedHostError);
    await expect(fetchPage('ftp://exemplo.com/')).rejects.toBeInstanceOf(BlockedHostError);
  });
});

describe('prospecção (API)', () => {
  it('pesquisa em duas páginas, separa com e sem site, ordena por oportunidade e conta o uso', async () => {
    const { agent } = await newUser();
    calls.length = 0;
    const r = await agent.post('/api/prospect/search').send({ query: 'padarias', locationText: 'Campinas SP', maxResults: 40 });
    expect(r.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(calls[0].headers['x-goog-api-key']).toBe('chave-de-teste-places-1234567890');
    expect(String(calls[0].headers['x-goog-fieldmask'])).toContain('places.websiteUri');
    expect(calls[0].body).toMatchObject({ textQuery: 'padarias em Campinas SP', languageCode: 'pt-BR', regionCode: 'BR' });
    expect(calls[1].body.pageToken).toBe('p2');
    expect(r.body.summary).toEqual({ total: 4, noSite: 2, withSite: 2 }); // a fechada some
    expect(r.body.results.map((x: any) => x.name)).toEqual(['Padaria Sem Site', 'Studio Insta', 'Pizza Grátis', 'Clínica Moderna']);
    expect(r.body.results.map((x: any) => x.websiteKind)).toEqual(['none', 'social', 'basic', 'site']);
    expect(r.body.usage).toEqual({ used: 2, cap: 100 });
    expect((await agent.get('/api/prospect/status')).body.usage.used).toBe(2);
  });

  it('usa a localização do aparelho (raio) e valida o pedido', async () => {
    const { agent } = await newUser();
    calls.length = 0;
    const ok = await agent.post('/api/prospect/search').send({ query: 'academias', lat: -22.9, lng: -47.06, radiusKm: 3 });
    expect(ok.status).toBe(200);
    expect(calls[0].body).toMatchObject({ textQuery: 'academias', locationBias: { circle: { center: { latitude: -22.9, longitude: -47.06 }, radius: 3000 } } });
    expect((await agent.post('/api/prospect/search').send({ query: 'x' })).status).toBe(400);
    expect((await agent.post('/api/prospect/search').send({ query: 'padarias' })).status).toBe(400); // sem local
  });

  it('trava mensal de consultas evita cobrança surpresa', async () => {
    const { agent } = await newUser();
    await agent.put('/api/prospect/settings').send({ monthlyCap: 3 });
    expect((await agent.post('/api/prospect/search').send({ query: 'a1', locationText: 'X', maxResults: 40 })).status).toBe(200); // 2 usadas
    const blocked = await agent.post('/api/prospect/search').send({ query: 'a2', locationText: 'X', maxResults: 40 }); // 2+2 > 3
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('cap_reached');
    expect((await agent.post('/api/prospect/search').send({ query: 'a3', locationText: 'X', maxResults: 20 })).status).toBe(200); // 3 de 3
  });

  it('erros do Google viram mensagens claras; sem chave pede configuração', async () => {
    const { agent } = await newUser();
    failWith = 403;
    const r = await agent.post('/api/prospect/search').send({ query: 'padarias', locationText: 'Campinas' });
    failWith = 0;
    expect(r.status).toBe(403);
    expect(r.body.error).toContain('Places API (New)');
    const key = process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.GOOGLE_PLACES_API_KEY;
    const none = await agent.post('/api/prospect/search').send({ query: 'padarias', locationText: 'Campinas' });
    process.env.GOOGLE_PLACES_API_KEY = key;
    expect(none.status).toBe(400);
    expect(none.body.code).toBe('not_configured');
  });

  it('salva leads (recalculando nota), atualiza status, converte em cliente e registra envios', async () => {
    const { agent } = await newUser();
    const s = (await agent.post('/api/prospect/search').send({ query: 'padarias', locationText: 'Campinas', maxResults: 40 })).body;
    // o navegador tenta forjar a nota e o tipo de site — o servidor recalcula
    const forged = s.results.map((x: any) => ({ ...x, score: 100, websiteKind: 'none' }));
    const saved = await agent.post('/api/prospect/leads').send({ segment: 'padarias', places: forged });
    expect(saved.status).toBe(201);
    const leads = saved.body.leads;
    expect(leads).toHaveLength(4);
    expect(leads.find((l: any) => l.name === 'Clínica Moderna')).toMatchObject({ websiteKind: 'site', city: 'Campinas', state: 'SP', segment: 'padarias' });
    expect(leads.find((l: any) => l.name === 'Clínica Moderna').score).toBeLessThan(80);
    // salvar de novo não duplica e a busca marca como já salvo
    await agent.post('/api/prospect/leads').send({ places: forged });
    expect((await agent.get('/api/prospect/leads')).body.leads).toHaveLength(4);
    const again = (await agent.post('/api/prospect/search').send({ query: 'padarias', locationText: 'Campinas' })).body;
    expect(again.results.find((x: any) => x.name === 'Padaria Sem Site').leadId).toBeTruthy();

    const lead = leads.find((l: any) => l.name === 'Padaria Sem Site');
    // modelos padrão
    const tpls = (await agent.get('/api/prospect/templates')).body.templates;
    expect(tpls.map((t: any) => t.kind)).toEqual(['no_site', 'social', 'site', 'followup']);
    expect(tpls[0].body).toContain('responder SAIR');

    // envio: registra, muda para "contatado" e conta no dia
    const m = await agent.post('/api/prospect/messages').send({ leadId: lead.id, templateId: tpls[0].id, body: 'Olá, Padaria!', channel: 'whatsapp' });
    expect(m.status).toBe(201);
    expect(m.body.stats).toMatchObject({ today: 1, week: 1, dailyLimit: 40 });
    const after = (await agent.get('/api/prospect/leads')).body.leads.find((l: any) => l.id === lead.id);
    expect(after).toMatchObject({ status: 'contacted', contactCount: 1 });
    expect((await agent.get(`/api/prospect/leads/${lead.id}/messages`)).body.messages).toHaveLength(1);

    // respondeu + anotações; depois vira cliente
    const p = await agent.patch(`/api/prospect/leads/${lead.id}`).send({ status: 'replied', notes: 'Quer ver exemplo' });
    expect(p.body.lead).toMatchObject({ status: 'replied', notes: 'Quer ver exemplo' });
    const conv = await agent.post(`/api/prospect/leads/${lead.id}/convert`).send({});
    expect(conv.status).toBe(201);
    const client = (await agent.get(`/api/clients/${conv.body.clientId}`)).body.client;
    expect(client).toMatchObject({ name: 'Padaria Sem Site', phone: '(19) 91234-5678' });
    expect((await agent.get('/api/prospect/leads')).body.leads.find((l: any) => l.id === lead.id)).toMatchObject({ status: 'won', clientId: conv.body.clientId });
    expect((await agent.post(`/api/prospect/leads/${lead.id}/convert`).send({})).body.created).toBe(false);
  });

  it('análise de site: bloqueia endereços internos e exige site', async () => {
    const { agent, user } = await newUser();
    const saved = await agent.post('/api/prospect/leads').send({ places: [
      { placeId: 'x1', name: 'Interno', website: 'http://127.0.0.1:9/' },
      { placeId: 'x2', name: 'Sem site' },
    ] });
    const [a, b] = ['Interno', 'Sem site'].map((n) => saved.body.leads.find((l: any) => l.name === n));
    const r = await agent.post(`/api/prospect/leads/${a.id}/analyze`).send({});
    expect(r.status).toBe(200);
    expect(r.body.analysis.error).toBe('blocked');
    expect((await agent.post(`/api/prospect/leads/${b.id}/analyze`).send({})).status).toBe(400);
    expect((await query('SELECT site_analysis FROM prospect_leads WHERE id = $1 AND user_id = $2', [a.id, user.id])).rows[0].site_analysis.error).toBe('blocked');
  });

  it('modelos: criar, editar, apagar; configurações pessoais', async () => {
    const { agent } = await newUser();
    await agent.get('/api/prospect/templates');
    const t = await agent.post('/api/prospect/templates').send({ name: 'Meu modelo', kind: 'custom', body: 'Olá {nome}, tudo bem?' });
    expect(t.status).toBe(201);
    expect((await agent.put(`/api/prospect/templates/${t.body.template.id}`).send({ name: 'Meu modelo 2', kind: 'custom', body: 'Oi {nome}!' })).body.template.name).toBe('Meu modelo 2');
    expect((await agent.post('/api/prospect/templates').send({ name: '', body: 'x' })).status).toBe(400);
    expect((await agent.delete(`/api/prospect/templates/${t.body.template.id}`)).status).toBe(200);
    const s = await agent.put('/api/prospect/settings').send({ myName: 'João', myCompany: 'MX Sites', offer: 'Site pronto em 7 dias.', price: 'R$ 69/mês' });
    expect(s.body.settings).toMatchObject({ myName: 'João', myCompany: 'MX Sites', monthlyCap: 100, dailyLimit: 40 });
  });

  it('isolamento entre usuários', async () => {
    const a = await newUser();
    const b = await newUser();
    const lead = (await a.agent.post('/api/prospect/leads').send({ places: [{ placeId: 'iso', name: 'Privado' }] })).body.leads[0];
    expect((await b.agent.patch(`/api/prospect/leads/${lead.id}`).send({ status: 'lost' })).status).toBe(404);
    expect((await b.agent.delete(`/api/prospect/leads/${lead.id}`)).status).toBe(404);
    expect((await b.agent.post(`/api/prospect/leads/${lead.id}/convert`).send({})).status).toBe(404);
    expect((await b.agent.post('/api/prospect/messages').send({ leadId: lead.id, body: 'oi' })).status).toBe(404);
    expect((await b.agent.get('/api/prospect/leads')).body.leads).toHaveLength(0);
  });
});
