import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarPlus, Copy, MessageCircle, Phone, Search, Send, SkipForward, Sparkles, Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import { PlaceInfo, ScorePill, SiteBadge } from './ProspectBits';
import { api, ApiError } from '../lib/api';
import { addDays, todayIn } from '../lib/dates';
import {
  KIND_LABEL, STATUS_COLOR, STATUS_LABEL, buildVars, defaultTemplateKind, hasRealSite, renderTemplate, telLink, useLeads, useLogMessage, useMsgStats, useProspectRefresh,
  useProspectStatus, useTemplates, waLink, type Lead, type LeadStatus, type SiteAnalysis, type Template,
} from '../lib/prospect';
import { useSettings, useTaskMutations } from '../lib/queries';
import { useUI } from '../lib/ui';

const STATUS_ORDER: LeadStatus[] = ['new', 'contacted', 'replied', 'meeting', 'won', 'lost', 'optout'];
const ago = (iso: string | null) => {
  if (!iso) return null;
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? 'hoje' : d === 1 ? 'ontem' : `há ${d} dias`;
};

/* ---------------- Aba Leads ---------------- */
export function LeadsTab() {
  const { data: leads = [], isLoading } = useLeads();
  const { data: templates = [] } = useTemplates();
  const [status, setStatus] = useState<LeadStatus | 'all'>('all');
  const [site, setSite] = useState<'all' | 'nosite' | 'site'>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [select, setSelect] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [queue, setQueue] = useState<Lead[] | null>(null);

  const counts = useMemo(() => { const c: Record<string, number> = { all: leads.length }; for (const l of leads) c[l.status] = (c[l.status] ?? 0) + 1; return c; }, [leads]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return leads.filter((l) => (status === 'all' || l.status === status) && (site === 'all' || (site === 'site') === hasRealSite(l.websiteKind)) && (!t || `${l.name} ${l.phone ?? ''} ${l.city ?? ''} ${l.category ?? ''}`.toLowerCase().includes(t)));
  }, [leads, status, site, q]);
  const current = open ? leads.find((l) => l.id === open) : null;

  if (isLoading) return <div className="skeleton" style={{ height: 160 }} />;
  if (!leads.length) return <div className="group"><div className="empty"><b>Nenhum lead salvo ainda</b><p className="small">Faça uma busca na aba Buscar e salve as empresas que quiser abordar.</p></div></div>;

  const pickHot = () => setPicked(new Set(leads.filter((l) => l.status === 'new' && l.whatsappCapable && !hasRealSite(l.websiteKind)).map((l) => l.id)));

  return (
    <>
      <div className="chips" style={{ marginBottom: 10 }}>
        {(['all', ...STATUS_ORDER] as const).filter((s) => s === 'all' || counts[s]).map((s) => (
          <button key={s} className={`chip ${status === s ? 'on' : ''}`} onClick={() => setStatus(s)}>{s === 'all' ? 'Todos' : STATUS_LABEL[s]} · {counts[s] ?? 0}</button>
        ))}
      </div>
      <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <div className="search grow" style={{ margin: 0, minWidth: 160 }}><Search size={17} /><input className="input" type="search" placeholder="Buscar lead…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar lead" /></div>
        <div className="seg">{([['all', 'Todos'], ['nosite', 'Sem site'], ['site', 'Com site']] as const).map(([k, l]) => <button key={k} className={site === k ? 'on' : ''} onClick={() => setSite(k)}>{l}</button>)}</div>
      </div>
      <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <button className={`btn sm ${select ? 'primary' : ''}`} onClick={() => { setSelect(!select); setPicked(new Set()); }}>{select ? 'Cancelar seleção' : 'Selecionar para enviar mensagem'}</button>
        {select && <button className="btn sm" onClick={pickHot}>Marcar novos sem site (celular)</button>}
        {select && <button className="btn sm" onClick={() => setPicked(new Set(list.map((l) => l.id)))}>Marcar todos ({list.length})</button>}
        {select && picked.size > 0 && <button className="btn sm primary" onClick={() => setQueue(leads.filter((l) => picked.has(l.id)))}><Send size={14} /> Disparar ({picked.size})</button>}
      </div>

      <div className="group">
        {list.length === 0 && <div className="empty small">Nenhum lead com esses filtros.</div>}
        {list.map((l) => (
          <div key={l.id} className="rem" onClick={() => (select ? setPicked((s) => { const n = new Set(s); n.has(l.id) ? n.delete(l.id) : n.add(l.id); return n; }) : setOpen(l.id))}>
            {select && <input type="checkbox" readOnly checked={picked.has(l.id)} style={{ width: 20, height: 20, marginTop: 3 }} aria-label={`Selecionar ${l.name}`} />}
            <div className="body">
              <div className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}><b style={{ fontSize: 16 }}>{l.name}</b><ScorePill score={l.score} /></div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                <span className="badge" style={{ background: `color-mix(in srgb, ${STATUS_COLOR[l.status]} 16%, transparent)`, color: STATUS_COLOR[l.status] }}>{STATUS_LABEL[l.status]}</span>
                <SiteBadge kind={l.websiteKind} />
                {l.phone ? <span className="badge">{l.whatsappCapable ? 'WhatsApp' : 'Fixo'}</span> : <span className="badge">Sem telefone</span>}
                {l.lastContactedAt && <span className="xs faint">contato {ago(l.lastContactedAt)}{l.contactCount > 1 ? ` · ${l.contactCount}x` : ''}</span>}
              </div>
              <div className="xs muted" style={{ marginTop: 4 }}>{[l.category, l.city].filter(Boolean).join(' · ')}{l.phone ? ` · ${l.phone}` : ''}</div>
            </div>
          </div>
        ))}
      </div>

      {current && <LeadSheet lead={current} templates={templates} onClose={() => setOpen(null)} />}
      {queue && <SendQueue leads={queue} templates={templates} onClose={() => { setQueue(null); setSelect(false); setPicked(new Set()); }} />}
    </>
  );
}

/* ---------------- Ficha do lead ---------------- */
function LeadSheet({ lead, templates, onClose }: { lead: Lead; templates: Template[]; onClose: () => void }) {
  const nav = useNavigate();
  const refresh = useProspectRefresh();
  const { data: ps } = useProspectStatus();
  const { data: settings } = useSettings();
  const { create } = useTaskMutations();
  const log = useLogMessage();
  const { toast } = useUI();
  const [notes, setNotes] = useState(lead.notes);
  const [analysis, setAnalysis] = useState<SiteAnalysis | null>(lead.siteAnalysis);
  const [analyzing, setAnalyzing] = useState(false);
  const wanted = defaultTemplateKind(lead.websiteKind);
  const [tplId, setTplId] = useState(templates.find((t) => t.kind === wanted)?.id ?? templates[0]?.id ?? '');
  const [msg, setMsg] = useState('');
  const [touched, setTouched] = useState(false);
  const [history, setHistory] = useState<{ id: string; channel: string; body: string; sentAt: string }[]>([]);
  const [confirmDel, setConfirmDel] = useState(false);

  const tpl = templates.find((t) => t.id === tplId);
  useEffect(() => {
    if (!touched && tpl && ps) setMsg(renderTemplate(tpl.body, buildVars({ ...lead, siteAnalysis: analysis }, ps.settings)));
  }, [tpl, ps, analysis, touched]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void api<{ messages: typeof history }>(`/prospect/leads/${lead.id}/messages`).then((r) => setHistory(r.messages)).catch(() => {}); }, [lead.id, lead.contactCount]);

  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : 'Algo deu errado.', { kind: 'error' });
  const patch = async (data: Partial<Pick<Lead, 'status' | 'notes'>>) => { try { await api(`/prospect/leads/${lead.id}`, { method: 'PATCH', body: data }); await refresh(); } catch (e) { fail(e); } };

  async function analyze() {
    setAnalyzing(true);
    try { const r = await api<{ analysis: SiteAnalysis }>(`/prospect/leads/${lead.id}/analyze`, { method: 'POST', body: {} }); setAnalysis(r.analysis); await refresh(); }
    catch (e) { fail(e); } finally { setAnalyzing(false); }
  }

  function sendWhatsApp() {
    window.open(waLink(lead.phone, msg), '_blank', 'noopener'); // abre na hora (permitido pelo navegador)
    log.mutate({ leadId: lead.id, templateId: tplId || null, body: msg, channel: 'whatsapp' }, { onError: fail });
  }
  const copy = () => { void navigator.clipboard?.writeText(msg); log.mutate({ leadId: lead.id, templateId: tplId || null, body: msg, channel: 'copy' }); toast('Mensagem copiada'); };

  async function remind(days: number) {
    const date = addDays(todayIn(settings?.timezone ?? 'America/Sao_Paulo'), days);
    try {
      await create.mutateAsync({ title: `Prospecção — ${lead.name}: retornar contato`, date, description: [lead.phone, lead.website].filter(Boolean).join(' · '), reminders: [0], priority: 'medium' });
      toast(`Lembrete criado para ${date.split('-').reverse().slice(0, 2).join('/')}`);
    } catch (e) { fail(e); }
  }

  async function convert() {
    try { const r = await api<{ clientId: string }>(`/prospect/leads/${lead.id}/convert`, { method: 'POST', body: {} }); await refresh(); toast('Virou cliente!'); onClose(); nav(`/clientes/${r.clientId}`); } catch (e) { fail(e); }
  }

  const stats = useMsgStats().data;
  const tooMany = !!stats && stats.today >= stats.dailyLimit;

  return (
    <Modal title={lead.name} onClose={onClose}>
      <div className="sheet-body">
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}><ScorePill score={lead.score} /><SiteBadge kind={lead.websiteKind} />{lead.category && <span className="badge">{lead.category}</span>}</div>
        <PlaceInfo p={lead} />

        <div className="field"><span className="label">Andamento</span>
          <div className="chips">{STATUS_ORDER.map((s) => <button key={s} className={`chip ${lead.status === s ? 'on' : ''}`} style={lead.status === s ? { background: STATUS_COLOR[s] } : undefined} onClick={() => void patch({ status: s })}>{STATUS_LABEL[s]}</button>)}</div></div>

        {lead.website && (
          <div className="understood">
            <div className="row" style={{ justifyContent: 'space-between' }}><div className="k">Análise do site</div>
              <button className="btn sm" onClick={analyze} disabled={analyzing}><Sparkles size={14} /> {analyzing ? 'Analisando…' : analysis ? 'Analisar de novo' : 'Analisar site'}</button></div>
            {analysis ? (
              <>
                <div className="row xs muted" style={{ gap: 10, flexWrap: 'wrap' }}>
                  {analysis.status > 0 && <span>Respondeu em {(analysis.ms / 1000).toFixed(1)} s</span>}{analysis.platform && <span>{analysis.platform}</span>}{analysis.title && <span className="truncate" style={{ maxWidth: 200 }}>“{analysis.title}”</span>}
                </div>
                <ul className="small" style={{ margin: '4px 0 0', paddingLeft: 18 }}>{analysis.hints.map((h) => <li key={h}>{h}</li>)}</ul>
                <p className="xs faint">Esses pontos entram sozinhos na variável {'{dicas}'} do modelo “Já tem site”.</p>
              </>
            ) : <p className="small muted">Veja se o site é seguro, adaptado ao celular, tem WhatsApp e se está desatualizado — bons argumentos de venda.</p>}
          </div>
        )}

        <div className="understood">
          <div className="k">Mensagem</div>
          <div className="field"><select className="select" value={tplId} onChange={(e) => { setTplId(e.target.value); setTouched(false); }} aria-label="Modelo">{templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({KIND_LABEL[t.kind]})</option>)}</select></div>
          <textarea className="textarea" style={{ minHeight: 150, fontSize: 15 }} value={msg} onChange={(e) => { setMsg(e.target.value); setTouched(true); }} aria-label="Mensagem" />
          {tooMany && <p className="small" style={{ color: 'var(--warn)' }}>⚠️ Você já enviou {stats!.today} hoje (limite que você definiu: {stats!.dailyLimit}). Muitas mensagens de uma vez podem bloquear o seu WhatsApp.</p>}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {lead.phone ? (
              <button className="btn primary" onClick={sendWhatsApp} disabled={!msg.trim()}><MessageCircle size={17} /> {lead.whatsappCapable ? 'Enviar no WhatsApp' : 'WhatsApp (fixo, pode não funcionar)'}</button>
            ) : <span className="small muted">Sem telefone — copie a mensagem e procure outro contato.</span>}
            {lead.phone && <a className="btn" href={telLink(lead.phone)}><Phone size={17} /> Ligar</a>}
            <button className="btn" onClick={copy}><Copy size={17} /> Copiar</button>
          </div>
          {history.length > 0 && <p className="xs faint">Último envio {ago(history[0].sentAt)} · {history.length} {history.length === 1 ? 'registro' : 'registros'}.</p>}
        </div>

        <div className="field"><label htmlFor="ln">Anotações</label>
          <textarea id="ln" className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== lead.notes && void patch({ notes })} placeholder="O que ele disse, preço combinado, quando ligar de novo…" /></div>

        <div className="field"><span className="label">Agendar retorno na agenda</span>
          <div className="chips">{[['Amanhã', 1], ['Em 3 dias', 3], ['Em 7 dias', 7], ['Em 15 dias', 15]].map(([l, d]) => <button key={l as string} className="chip" onClick={() => void remind(d as number)}><CalendarPlus size={13} /> {l}</button>)}</div></div>

        <div className="row" style={{ flexWrap: 'wrap' }}>
          {lead.clientId ? <button className="btn" onClick={() => nav(`/clientes/${lead.clientId}`)}>Abrir cliente</button> : <button className="btn primary" onClick={convert}>Virar cliente</button>}
          {!confirmDel ? <button className="btn danger" onClick={() => setConfirmDel(true)}><Trash2 size={16} /> Apagar</button>
            : <button className="btn danger solid" onClick={async () => { try { await api(`/prospect/leads/${lead.id}`, { method: 'DELETE' }); await refresh(); onClose(); } catch (e) { fail(e); } }}>Confirmar exclusão</button>}
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- Fila de envio (um toque por cliente) ---------------- */
function SendQueue({ leads, templates, onClose }: { leads: Lead[]; templates: Template[]; onClose: () => void }) {
  const { data: ps } = useProspectStatus();
  const { data: stats } = useMsgStats();
  const log = useLogMessage();
  const { toast } = useUI();
  const eligible = useMemo(() => leads.filter((l) => l.phone && l.status !== 'optout'), [leads]);
  const [i, setI] = useState(0);
  const [sent, setSent] = useState(0);
  const [tplId, setTplId] = useState<string | 'auto'>('auto');
  const [text, setText] = useState('');
  const [edited, setEdited] = useState(false);
  const [ack, setAck] = useState(false);

  const lead = eligible[i];
  const tpl = !lead ? undefined : tplId === 'auto' ? templates.find((t) => t.kind === defaultTemplateKind(lead.websiteKind)) ?? templates[0] : templates.find((t) => t.id === tplId);
  useEffect(() => { if (lead && tpl && ps) { setText(renderTemplate(tpl.body, buildVars(lead, ps.settings))); setEdited(false); } }, [lead?.id, tpl?.id, ps]); // eslint-disable-line react-hooks/exhaustive-deps

  const todayCount = (stats?.today ?? 0) + sent;
  const limit = stats?.dailyLimit ?? 40;
  const over = todayCount >= limit;

  const next = () => setI((n) => n + 1);
  function send() {
    if (!lead || !text.trim()) return;
    window.open(waLink(lead.phone, text), '_blank', 'noopener');
    log.mutate({ leadId: lead.id, templateId: tpl?.id ?? null, body: text, channel: 'whatsapp' }, { onError: () => toast('Não consegui registrar o envio.', { kind: 'error' }) });
    setSent((n) => n + 1);
    next();
  }

  return (
    <Modal title="Fila de envio" onClose={onClose}>
      <div className="sheet-body">
        {!lead ? (
          <div className="col center" style={{ gap: 10, padding: '14px 0' }}>
            <b style={{ fontSize: 20 }}>Fila concluída 🎉</b>
            <p className="muted">{sent} {sent === 1 ? 'mensagem aberta' : 'mensagens abertas'} no WhatsApp{leads.length - eligible.length > 0 ? ` · ${leads.length - eligible.length} sem telefone ignorados` : ''}.</p>
            <p className="small muted">Os leads contatados passaram para “Contatado”. Quando alguém responder, mude o andamento na ficha dele.</p>
            <button className="btn primary" onClick={onClose}>Fechar</button>
          </div>
        ) : (
          <>
            <div className="row small muted" style={{ justifyContent: 'space-between' }}><span>{i + 1} de {eligible.length}</span><span>Hoje: {todayCount}/{limit}</span></div>
            <div className="progress"><div style={{ width: `${(i / eligible.length) * 100}%` }} /></div>
            {over && (
              <div className="banner small" style={{ background: 'var(--danger-soft)' }}>
                <div>⚠️ Você atingiu o limite diário que definiu ({limit}). Enviar muito de uma vez pode bloquear seu WhatsApp. Faça o resto amanhã.<label className="row" style={{ marginTop: 6, cursor: 'pointer' }}><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> Entendo o risco e quero continuar</label></div>
              </div>
            )}
            <div className="understood">
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><b style={{ fontSize: 18 }}>{lead.name}</b><ScorePill score={lead.score} /></div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}><SiteBadge kind={lead.websiteKind} /><span className="badge">{lead.whatsappCapable ? 'Celular' : 'Fixo'}</span>{lead.phone && <span className="small muted">{lead.phone}</span>}</div>
              {!lead.whatsappCapable && <p className="small" style={{ color: 'var(--warn)' }}>Telefone fixo: em geral não tem WhatsApp. Prefira ligar, ou pule.</p>}
            </div>
            <div className="field"><label>Modelo</label>
              <select className="select" value={tplId} onChange={(e) => setTplId(e.target.value)}><option value="auto">Automático (pelo tipo de site)</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            <textarea className="textarea" style={{ minHeight: 170, fontSize: 15 }} value={text} onChange={(e) => { setText(e.target.value); setEdited(true); }} aria-label="Mensagem para este cliente" />
            {edited && <p className="xs faint">Você editou só esta mensagem; o modelo não muda.</p>}
            <div className="row">
              <button className="btn grow" onClick={next}><SkipForward size={16} /> Pular</button>
              <button className="btn primary grow" onClick={send} disabled={!text.trim() || (over && !ack)}><Send size={16} /> Abrir no WhatsApp</button>
            </div>
            <p className="xs faint">O WhatsApp abre com a mensagem pronta; você confere e toca em enviar. Um por vez, como uma pessoa faria — é o que protege sua conta.</p>
          </>
        )}
      </div>
    </Modal>
  );
}
