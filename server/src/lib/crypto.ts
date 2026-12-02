import crypto from 'node:crypto';
import { config } from '../config.js';

function key() {
  return Buffer.from(crypto.hkdfSync('sha256', config.sessionSecret || 'dev-secret', 'myday', 'stored-secrets', 32));
}

/** AES-256-GCM: devolve base64(iv | tag | texto cifrado) */
export function encrypt(plain: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}

export function decrypt(blob: string) {
  const raw = Buffer.from(blob, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}
