import { ExternalLink, MapPin, Phone, Star } from 'lucide-react';
import { digitsBR, scoreInfo, siteBadge, telLink, type PlaceResult, type Lead } from '../lib/prospect';

export function ScorePill({ score }: { score: number }) {
  const s = scoreInfo(score);
  return <span className="badge" style={{ background: `color-mix(in srgb, ${s.color} 16%, transparent)`, color: s.color }} title="Nota de oportunidade (0–100)">{s.emoji} {s.label} · {score}</span>;
}

export function SiteBadge({ kind }: { kind: PlaceResult['websiteKind'] }) {
  const b = siteBadge(kind);
  return <span className="badge" style={{ background: `color-mix(in srgb, ${b.color} 16%, transparent)`, color: b.color }}>{b.text}</span>;
}

export function PlaceInfo({ p }: { p: Pick<PlaceResult | Lead, 'phone' | 'whatsappCapable' | 'rating' | 'reviews' | 'address' | 'mapsUrl' | 'website'> }) {
  return (
    <div className="col" style={{ gap: 3, marginTop: 6 }}>
      <div className="row xs" style={{ gap: 10, flexWrap: 'wrap' }}>
        {p.phone ? <a href={telLink(p.phone)} className="row" style={{ gap: 4, color: 'var(--text)' }}><Phone size={12} /> {p.phone}</a> : <span className="faint">Sem telefone</span>}
        {p.phone && <span className="badge" style={{ fontSize: 11 }}>{p.whatsappCapable ? 'Celular (WhatsApp)' : digitsBR(p.phone) ? 'Fixo' : ''}</span>}
        {p.rating != null && <span className="row" style={{ gap: 3, color: 'var(--text-2)' }}><Star size={12} fill="#ff9500" color="#ff9500" /> {p.rating.toFixed(1)}{p.reviews != null ? ` (${p.reviews})` : ''}</span>}
      </div>
      {p.address && <div className="xs muted row" style={{ gap: 4, alignItems: 'flex-start' }}><MapPin size={12} style={{ marginTop: 2 }} /><span>{p.address}</span></div>}
      <div className="row xs" style={{ gap: 12, flexWrap: 'wrap' }}>
        {p.mapsUrl && <a href={p.mapsUrl} target="_blank" rel="noreferrer" className="row" style={{ gap: 3 }}><ExternalLink size={11} /> Ver no Maps</a>}
        {p.website && <a href={p.website} target="_blank" rel="noreferrer" className="row truncate" style={{ gap: 3, maxWidth: 220 }}><ExternalLink size={11} /> {p.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>}
      </div>
    </div>
  );
}
