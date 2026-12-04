/** Regras de prospecção: classificação do site, telefone, nota de oportunidade e análise de HTML. */

export type WebsiteKind = 'none' | 'social' | 'basic' | 'site';

const SOCIAL = ['instagram.com', 'facebook.com', 'fb.com', 'fb.me', 'm.facebook.com', 'linktr.ee', 'linktree.com', 'beacons.ai', 'bio.link', 'bio.site', 'wa.me',
  'whatsapp.com', 'api.whatsapp.com', 'tiktok.com', 'twitter.com', 'x.com', 'youtube.com', 'ifood.com.br', 'linkedin.com', 'lnk.bio', 'campsite.bio', 'taplink.cc', 'wa.link'];
const BASIC = ['business.site', 'wixsite.com', 'sites.google.com', 'weebly.com', 'blogspot.com', 'wordpress.com', 'carrd.co', 'webnode.com', 'webflow.io', 'godaddysites.com', 'mystrikingly.com'];

const hostOf = (u: string) => {
  try { return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
};
const matches = (host: string, list: string[]) => list.some((d) => host === d || host.endsWith(`.${d}`));

/** "Só rede social" e sites gratuitos contam como oportunidade: o negócio não tem site de verdade. */
export function classifyWebsite(url: string | null | undefined): WebsiteKind {
  if (!url) return 'none';
  const h = hostOf(url);
  if (!h) return 'none';
  if (matches(h, SOCIAL)) return 'social';
  if (matches(h, BASIC)) return 'basic';
  return 'site';
}

/** Dígitos do telefone sem o 55 do Brasil. */
export function phoneDigits(p: string | null | undefined) {
  const d = (p ?? '').replace(/\D/g, '');
  return d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
}

/** Celular brasileiro (DDD + 9 dígitos começando com 9) aceita WhatsApp; fixo, em geral, não. */
export function isMobileBR(p: string | null | undefined) {
  const d = phoneDigits(p);
  return d.length === 11 && d[2] === '9';
}

export function scoreLead(l: { websiteKind: WebsiteKind; phone: string | null; rating: number | null; reviews: number | null }) {
  let s = 35;
  s += { none: 40, social: 34, basic: 20, site: 0 }[l.websiteKind];
  if (l.phone) s += isMobileBR(l.phone) ? 12 : 7; else s -= 15;
  if ((l.rating ?? 0) >= 4.2) s += 5;
  if ((l.reviews ?? 0) >= 30) s += 4;
  if ((l.reviews ?? 0) >= 150) s += 4;
  return Math.max(0, Math.min(100, s));
}
export const scoreLabel = (s: number) => (s >= 80 ? 'hot' : s >= 60 ? 'warm' : 'cold');

export function cityOf(address: string | null | undefined): { city: string | null; state: string | null } {
  const m = (address ?? '').match(/,\s*([^,\-]+?)\s*-\s*([A-Z]{2})\b/);
  return m ? { city: m[1].trim(), state: m[2] } : { city: null, state: null };
}

/* ---------------- Análise do HTML de um site ---------------- */
export interface SiteAnalysis {
  url: string; status: number; https: boolean; ms: number; title: string | null; mobileReady: boolean; whatsapp: boolean;
  copyrightYear: number | null; platform: string | null; hints: string[];
}

export function analyzeHtml(html: string, url: string, status: number, ms: number, nowYear = new Date().getFullYear()): SiteAnalysis {
  const lower = html.toLowerCase();
  const https = url.startsWith('https://');
  const title = (html.match(/<title[^>]*>([\s\S]{0,200}?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').trim() || null;
  const mobileReady = /<meta[^>]+name=["']viewport["']/i.test(html);
  const whatsapp = /wa\.me\/|api\.whatsapp\.com|whatsapp:\/\/|web\.whatsapp\.com/.test(lower);
  const years = [...html.matchAll(/(?:©|&copy;|copyright)\s*(?:20\d{2}|19\d{2}\s*)?(?:[-–]\s*)?(20\d{2}|19\d{2})/gi)].map((m) => Number(m[1]));
  const copyrightYear = years.length ? Math.max(...years) : null;
  const platform = lower.includes('wp-content') ? 'WordPress' : lower.includes('wixstatic') || lower.includes('wix.com') ? 'Wix'
    : lower.includes('squarespace') ? 'Squarespace' : lower.includes('shopify') ? 'Shopify' : lower.includes('webflow') ? 'Webflow' : null;
  const hints: string[] = [];
  if (!https) hints.push('não usa HTTPS (o navegador mostra “site não seguro”)');
  if (!mobileReady) hints.push('não parece adaptado para celular');
  if (!whatsapp) hints.push('não tem botão de WhatsApp para o cliente chamar');
  if (copyrightYear && copyrightYear <= nowYear - 3) hints.push(`rodapé com © ${copyrightYear} (parece desatualizado)`);
  if (ms > 3500) hints.push(`demora ${(ms / 1000).toFixed(1).replace('.', ',')} s para abrir`);
  if (status >= 400) hints.push(`respondeu com erro ${status}`);
  if (!hints.length) hints.push('site em boa forma — vale oferecer manutenção, SEO ou tráfego pago');
  return { url, status, https, ms, title, mobileReady, whatsapp, copyrightYear, platform, hints };
}
