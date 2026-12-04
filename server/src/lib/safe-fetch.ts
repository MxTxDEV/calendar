import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

/** Endereços que um servidor público jamais deve acessar (rede interna, metadados de nuvem etc.). */
export function isPrivateIp(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    if (x === '::1' || x === '::') return true;
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return /^(fc|fd|fe[89ab])/.test(x) || x.startsWith('ff');
  }
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

export class BlockedHostError extends Error {}

/** `lookup` que recusa IPs privados no exato momento da conexão (fecha a brecha de DNS rebinding). */
function guardedLookup(hostname: string, options: any, cb: any) {
  dns.lookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    const list = addrs as dns.LookupAddress[];
    if (!list.length || list.some((a) => isPrivateIp(a.address))) return cb(new BlockedHostError('Endereço não permitido.'));
    if (options?.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

export interface FetchedPage { status: number; url: string; body: string; ms: number }

/** Busca uma página pública com proteção contra SSRF, limite de tamanho, de tempo e de redirecionamentos. */
export async function fetchPage(rawUrl: string, opts: { timeoutMs?: number; maxBytes?: number; maxRedirects?: number } = {}): Promise<FetchedPage> {
  const { timeoutMs = 6000, maxBytes = 400_000, maxRedirects = 3 } = opts;
  const started = Date.now();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl) && !/^https?:\/\//i.test(rawUrl)) throw new BlockedHostError('Protocolo não permitido.');
  let url = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!['http:', 'https:'].includes(url.protocol)) throw new BlockedHostError('Protocolo não permitido.');
    if (net.isIP(url.hostname.replace(/^\[|\]$/g, '')) && isPrivateIp(url.hostname.replace(/^\[|\]$/g, ''))) throw new BlockedHostError('Endereço não permitido.');
    const res = await new Promise<{ status: number; location?: string; body: string }>((resolve, reject) => {
      const lib = url.protocol === 'https:' ? https : http;
      const req = lib.request(url, { method: 'GET', lookup: guardedLookup as any, timeout: timeoutMs, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MyDayBot/1.0)', Accept: 'text/html,*/*;q=0.5', 'Accept-Encoding': 'identity' } }, (r) => {
        const chunks: Buffer[] = [];
        let size = 0;
        r.on('data', (c: Buffer) => { size += c.length; if (size > maxBytes) { chunks.push(c.subarray(0, c.length - (size - maxBytes))); r.destroy(); } else chunks.push(c); });
        const done = () => resolve({ status: r.statusCode ?? 0, location: r.headers.location, body: Buffer.concat(chunks).toString('utf8') });
        r.on('end', done); r.on('close', done); r.on('error', done);
      });
      req.on('timeout', () => req.destroy(new Error('Tempo esgotado.')));
      req.on('error', reject);
      req.end();
    });
    if (res.status >= 300 && res.status < 400 && res.location) { url = new URL(res.location, url); continue; }
    return { status: res.status, url: url.toString(), body: res.body, ms: Date.now() - started };
  }
  throw new Error('Redirecionamentos demais.');
}
