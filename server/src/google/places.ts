import { classifyWebsite, cityOf, isMobileBR, scoreLead, type WebsiteKind } from '../lib/prospect.js';

export interface PlaceResult {
  placeId: string; name: string; address: string | null; city: string | null; state: string | null; category: string | null;
  phone: string | null; phoneIntl: string | null; whatsappCapable: boolean; website: string | null; websiteKind: WebsiteKind;
  rating: number | null; reviews: number | null; mapsUrl: string | null; lat: number | null; lng: number | null; score: number;
}

export class PlacesError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const FIELDS = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber', 'places.internationalPhoneNumber', 'places.websiteUri',
  'places.rating', 'places.userRatingCount', 'places.googleMapsUri', 'places.location', 'places.businessStatus', 'places.primaryTypeDisplayName',
  'nextPageToken',
].join(',');

const base = () => process.env.GOOGLE_PLACES_BASE ?? 'https://places.googleapis.com/v1';

export function toResult(p: any): PlaceResult | null {
  if (!p?.id || !p.displayName?.text) return null;
  if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') return null; // fechado ou temporariamente fechado
  const website: string | null = p.websiteUri ?? null;
  const phone: string | null = p.nationalPhoneNumber ?? null;
  const rating = typeof p.rating === 'number' ? p.rating : null;
  const reviews = typeof p.userRatingCount === 'number' ? p.userRatingCount : null;
  const websiteKind = classifyWebsite(website);
  const { city, state } = cityOf(p.formattedAddress);
  return {
    placeId: p.id, name: p.displayName.text, address: p.formattedAddress ?? null, city, state, category: p.primaryTypeDisplayName?.text ?? null,
    phone, phoneIntl: p.internationalPhoneNumber ?? null, whatsappCapable: isMobileBR(phone ?? p.internationalPhoneNumber), website, websiteKind,
    rating, reviews, mapsUrl: p.googleMapsUri ?? null, lat: p.location?.latitude ?? null, lng: p.location?.longitude ?? null,
    score: scoreLead({ websiteKind, phone: phone ?? p.internationalPhoneNumber ?? null, rating, reviews }),
  };
}

/** Pesquisa de texto na API Places (New). Cada página (até 20 resultados) conta como 1 consulta. */
export async function searchPlaces(
  apiKey: string,
  q: { textQuery: string; lat?: number; lng?: number; radiusM?: number; maxResults: number },
): Promise<{ places: PlaceResult[]; requests: number }> {
  const out: PlaceResult[] = [];
  const seen = new Set<string>();
  let token: string | undefined;
  let requests = 0;
  const pages = Math.max(1, Math.min(3, Math.ceil(q.maxResults / 20)));
  for (let i = 0; i < pages; i++) {
    const body: Record<string, unknown> = { textQuery: q.textQuery, languageCode: 'pt-BR', regionCode: 'BR', pageSize: 20 };
    if (q.lat !== undefined && q.lng !== undefined) {
      body.locationBias = { circle: { center: { latitude: q.lat, longitude: q.lng }, radius: Math.min(50000, q.radiusM ?? 5000) } };
    }
    if (token) body.pageToken = token;
    const res = await fetch(`${base()}/places:searchText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify(body),
    });
    requests++;
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const m = String(json?.error?.message ?? res.statusText);
      if (res.status === 403 || res.status === 401) throw new PlacesError(403, /billing/i.test(m) ? 'O Google exige uma conta de faturamento ativa no projeto para usar o Maps. Ative o faturamento no Google Cloud (há cota gratuita mensal).' : /not been used|disabled/i.test(m) ? 'A “Places API (New)” não está ativada no seu projeto do Google Cloud. Ative em APIs e serviços > Biblioteca.' : `Chave sem permissão: ${m}`);
      if (res.status === 400) throw new PlacesError(400, `Pesquisa inválida: ${m}`);
      if (res.status === 429) throw new PlacesError(429, 'O Google limitou as consultas por agora. Tente de novo em instantes.');
      throw new PlacesError(502, `O Google Maps não respondeu bem (${res.status}).`);
    }
    for (const p of json.places ?? []) {
      const r = toResult(p);
      if (r && !seen.has(r.placeId)) { seen.add(r.placeId); out.push(r); }
    }
    token = json.nextPageToken;
    if (!token || out.length >= q.maxResults) break;
  }
  return { places: out.slice(0, q.maxResults), requests };
}
