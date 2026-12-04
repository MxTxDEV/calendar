import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, KeyRound, LocateFixed, Search, ShieldAlert } from 'lucide-react';
import { LeadsTab } from '../components/ProspectLeads';
import { MessagesTab } from '../components/ProspectMessages';
import { PlaceInfo, ScorePill, SiteBadge } from '../components/ProspectBits';
import { api, ApiError } from '../lib/api';
import { NICHES, STATUS_COLOR, STATUS_LABEL, hasRealSite, useLeads, useProspectRefresh, useProspectStatus, type PlaceResult } from '../lib/prospect';
import { useUI } from '../lib/ui';

type Tab = 'buscar' | 'leads' | 'mensagens';
interface Found { places: PlaceResult[]; summary: { total: number; noSite: number; withSite: number }; segment: string; where: string }

export function ProspectPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('aba') as Tab) || 'buscar';
  const setTab = (t: Tab) => setParams({ aba: t }, { replace: true });
  const { data: leads = [] } = useLeads();
  const [found, setFound] = useState<Found | null>(null); // mantém o resultado ao trocar de aba

  return (
    <>
      <div className="page-head"><div><div className="eyebrow">Encontre clientes e ofereça seu serviço</div><h1>Prospecção</h1></div></div>
      <div className="seg" role="tablist" style={{ width: '100%', marginBottom: 16 }}>
        {([['buscar', 'Buscar'], ['leads', `Leads${leads.length ? ` (${leads.length})` : ''}`], ['mensagens', 'Mensagens']] as const).map(([k, l]) => (
          <button key={k} className={`grow ${tab === k ? 'on' : ''}`} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'buscar' && <SearchTab found={found} setFound={setFound} goLeads={() => setTab('leads')} />}
      {tab === 'leads' && <LeadsTab />}
      {tab === 'mensagens' && <MessagesTab />}
    </>
  );
}

/* ---------------- Configuração da chave do Google Maps ---------------- */
function KeySetup({ owner }: { owner: boolean }) {
  const refresh = useProspectRefresh();
  const { toast } = useUI();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try { await api('/prospect/key', { method: 'POST', body: { apiKey: key } }); setKey(''); toast('Chave salva. Já pode pesquisar!'); await refresh(); }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Não foi possível salvar.', { kind: 'error' }); } finally { setBusy(false); }
  }

  return (
    <div className="card pad col" style={{ gap: 12 }}>
      <div className="row"><span style={{ width: 38, height: 38, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent)' }}><KeyRound size={20} /></span>
        <div><b>Conecte o Google Maps</b><div className="small muted">Uma chave gratuita de criar, que permite pesquisar empresas na sua região.</div></div></div>
      {owner ? (
        <>
          <ol className="steps small">
            <li><span>No <b>console.cloud.google.com</b>, no mesmo projeto do MyDay, vá em <b>APIs e serviços › Biblioteca</b> e ative a <b>Places API (New)</b>.</span></li>
            <li><span>Em <b>Faturamento</b>, vincule uma conta de pagamento (o Google exige, mas dá uma cota gratuita mensal por tipo de consulta; <b>confira os preços atuais</b> no site do Google). Aqui você define um limite de consultas por mês para não ter surpresa.</span></li>
            <li><span>Em <b>Credenciais › Criar credenciais › Chave de API</b>. Em <b>Restrições da API</b>, escolha só a <b>Places API (New)</b>. Em <b>Restrições de aplicativo</b>, deixe <b>Nenhuma</b> (a chave é usada pelo servidor do MyDay).</span></li>
            <li><span>Cole a chave abaixo:</span></li>
          </ol>
          <input className="input" type="password" placeholder="Chave de API (AIza…)" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" aria-label="Chave de API" />
          <button className="btn primary sm" style={{ alignSelf: 'flex-start' }} onClick={save} disabled={busy || key.trim().length < 20}><Check size={14} /> Salvar chave</button>
        </>
      ) : <p className="small muted">Peça ao dono da instalação para configurar a chave do Google Maps.</p>}
    </div>
  );
}

/* ---------------- Aba Buscar ---------------- */
function SearchTab({ found, setFound, goLeads }: { found: Found | null; setFound: (f: Found | null) => void; goLeads: () => void }) {
  const { data: status } = useProspectStatus();
  const refresh = useProspectRefresh();
  const { toast } = useUI();
  const [q, setQ] = useState('');
  const [where, setWhere] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [radius, setRadius] = useState(5);
  const [max, setMax] = useState<20 | 40 | 60>(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [group, setGroup] = useState<'nosite' | 'site' | 'all'>('nosite');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [minRating, setMinRating] = useState(0);
  const [onlyMobile, setOnlyMobile] = useState(false);

  const list = useMemo(() => {
    if (!found) return [];
    return found.places.filter((p) => {
      if (group === 'nosite' && hasRealSite(p.websiteKind)) return false;
      if (group === 'site' && !hasRealSite(p.websiteKind)) return false;
      if (minRating && (p.rating ?? 0) < minRating) return false;
      if (onlyMobile && !p.whatsappCapable) return false;
      return true;
    });
  }, [found, group, minRating, onlyMobile]);

  if (!status) return <div className="skeleton" style={{ height: 200 }} />;
  if (!status.configured) return <KeySetup owner={status.owner} />;

  const locate = () => {
    if (!navigator.geolocation) return setError('Seu navegador não permite usar a localização.');
    navigator.geolocation.getCurrentPosition(
      (pos) => { setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setError(''); },
      () => setError('Não consegui pegar sua localização. Digite a cidade ou o bairro.'),
      { enableHighAccuracy: false, timeout: 10000 },
    );
  };

  async function search() {
    setError('');
    if (q.trim().length < 2) return setError('Diga o que procurar, por exemplo “restaurantes”.');
    if (!where.trim() && !coords) return setError('Digite a cidade/bairro ou toque em “Usar minha localização”.');
    setBusy(true);
    try {
      const r = await api<{ results: PlaceResult[]; summary: Found['summary']; usage: { used: number; cap: number } }>('/prospect/search', {
        method: 'POST', body: { query: q.trim(), locationText: where.trim() || undefined, ...(coords ? { lat: coords.lat, lng: coords.lng, radiusKm: radius } : {}), maxResults: max },
      });
      setFound({ places: r.results, summary: r.summary, segment: q.trim(), where: where.trim() || 'sua localização' });
      setPicked(new Set());
      setGroup(r.summary.noSite ? 'nosite' : 'all');
      await refresh();
    } catch (e) { setError(e instanceof ApiError ? e.message : 'A pesquisa falhou.'); } finally { setBusy(false); }
  }

  async function save(places: PlaceResult[]) {
    if (!places.length) return;
    try {
      const r = await api<{ leads: { id: string; placeId: string; status: PlaceResult['leadStatus'] }[] }>('/prospect/leads', { method: 'POST', body: { segment: found?.segment, places } });
      const m = new Map(r.leads.map((l) => [l.placeId, l]));
      setFound(found && { ...found, places: found.places.map((p) => (m.has(p.placeId) ? { ...p, leadId: m.get(p.placeId)!.id, leadStatus: m.get(p.placeId)!.status } : p)) });
      setPicked(new Set());
      toast(`${places.length} ${places.length === 1 ? 'lead salvo' : 'leads salvos'}`, { action: { label: 'Ver leads', run: goLeads } });
      await refresh();
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Não foi possível salvar.', { kind: 'error' }); }
  }

  const unsaved = list.filter((p) => !p.leadId);
  const costNote = `Esta busca usa ${max / 20} ${max === 20 ? 'consulta' : 'consultas'} do Google.`;

  return (
    <>
      <div className="card pad col" style={{ gap: 12 }}>
        <div className="field">
          <label htmlFor="pq">O que procurar</label>
          <input id="pq" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: restaurantes, clínicas, academias…" maxLength={80} onKeyDown={(e) => e.key === 'Enter' && void search()} />
          <div className="chips" style={{ marginTop: 4 }}>{NICHES.map((n) => <button key={n} type="button" className={`chip ${q.toLowerCase() === n.toLowerCase() ? 'on' : ''}`} onClick={() => setQ(n)}>{n}</button>)}</div>
        </div>
        <div className="field">
          <label htmlFor="pw">Onde</label>
          <div className="row">
            <input id="pw" className="input" value={where} onChange={(e) => setWhere(e.target.value)} placeholder="Cidade ou bairro (ex.: Campinas SP)" maxLength={120} onKeyDown={(e) => e.key === 'Enter' && void search()} />
            <button type="button" className={`btn ${coords ? 'primary' : ''}`} onClick={coords ? () => setCoords(null) : locate} title="Usar minha localização" aria-pressed={!!coords}><LocateFixed size={18} /></button>
          </div>
          {coords && (
            <div className="row small" style={{ marginTop: 4 }}>
              <span className="muted">📍 Perto de mim, raio de</span>
              <select className="select" style={{ width: 'auto', height: 34 }} value={radius} onChange={(e) => setRadius(Number(e.target.value))} aria-label="Raio">{[1, 3, 5, 10, 20, 50].map((r) => <option key={r} value={r}>{r} km</option>)}</select>
            </div>
          )}
        </div>
        <div className="grid2">
          <div className="field"><label htmlFor="pm">Quantos resultados</label>
            <select id="pm" className="select" value={max} onChange={(e) => setMax(Number(e.target.value) as 20 | 40 | 60)}><option value={20}>Até 20</option><option value={40}>Até 40</option><option value={60}>Até 60</option></select></div>
          <div className="field"><label>&nbsp;</label><button className="btn primary" onClick={search} disabled={busy}><Search size={17} /> {busy ? 'Buscando…' : 'Buscar'}</button></div>
        </div>
        <p className="xs faint">{costNote} Usadas este mês: <b>{status.usage.used}</b> de {status.usage.cap}.</p>
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>

      {found && (
        <section className="section">
          <div className="section-head"><h2>{found.summary.total} {found.summary.total === 1 ? 'empresa' : 'empresas'} em {found.where}</h2></div>
          <div className="seg" style={{ width: '100%', marginBottom: 10 }}>
            {([['nosite', `Sem site (${found.summary.noSite})`], ['site', `Com site (${found.summary.withSite})`], ['all', 'Todos']] as const).map(([k, l]) => (
              <button key={k} className={`grow ${group === k ? 'on' : ''}`} onClick={() => setGroup(k)}>{l}</button>
            ))}
          </div>
          <div className="row small" style={{ gap: 14, flexWrap: 'wrap', marginBottom: 10 }}>
            <label className="row" style={{ gap: 6 }}>Nota mínima
              <select className="select" style={{ width: 'auto', height: 32 }} value={minRating} onChange={(e) => setMinRating(Number(e.target.value))}><option value={0}>Qualquer</option><option value={4}>4,0+</option><option value={4.5}>4,5+</option></select></label>
            <label className="row" style={{ gap: 6, cursor: 'pointer' }}><input type="checkbox" checked={onlyMobile} onChange={(e) => setOnlyMobile(e.target.checked)} /> Só celular (aceita WhatsApp)</label>
          </div>
          <p className="xs faint" style={{ marginBottom: 8 }}>“Sem site” inclui quem só tem Instagram/Facebook. “Com site” inclui sites gratuitos/básicos. Ordenado por oportunidade.</p>

          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <button className="btn sm primary" disabled={!unsaved.length} onClick={() => save(unsaved)}>Salvar todos desta lista ({unsaved.length})</button>
            <button className="btn sm" disabled={!picked.size} onClick={() => save(found.places.filter((p) => picked.has(p.placeId)))}>Salvar selecionados ({picked.size})</button>
          </div>

          {list.length === 0 ? <div className="group"><div className="empty small">Nenhuma empresa com esses filtros.</div></div> : (
            <div className="group">
              {list.map((p) => (
                <div key={p.placeId} className="rem" style={{ cursor: 'default', alignItems: 'flex-start' }}>
                  <input type="checkbox" checked={picked.has(p.placeId) || !!p.leadId} disabled={!!p.leadId} style={{ width: 20, height: 20, marginTop: 3 }} aria-label={`Selecionar ${p.name}`}
                    onChange={(e) => setPicked((s) => { const n = new Set(s); e.target.checked ? n.add(p.placeId) : n.delete(p.placeId); return n; })} />
                  <div className="body">
                    <div className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                      <b style={{ fontSize: 16 }}>{p.name}</b><ScorePill score={p.score} />
                    </div>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      <SiteBadge kind={p.websiteKind} />{p.category && <span className="badge">{p.category}</span>}
                      {p.leadId && <span className="badge" style={{ color: STATUS_COLOR[p.leadStatus ?? 'new'] }}><Check size={11} /> Salvo · {STATUS_LABEL[p.leadStatus ?? 'new']}</span>}
                    </div>
                    <PlaceInfo p={p} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!found && (
        <div className="card pad small muted" style={{ marginTop: 14 }}>
          <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}><ShieldAlert size={18} style={{ marginTop: 2, flexShrink: 0 }} />
            <span>Os dados vêm do Google Maps. A busca mostra o <b>site</b> que a empresa cadastrou no Google: quem não tem (ou só tem Instagram) costuma ser o melhor prospecto para um site novo.</span></div>
        </div>
      )}
    </>
  );
}
