import { useMemo, useRef, useState } from 'react';
import { Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import { api, ApiError } from '../lib/api';
import {
  KIND_LABEL, VARIABLES, buildVars, renderTemplate, useMsgStats, useProspectRefresh, useProspectStatus, useTemplates, type PSettings, type Template, type TemplateKind,
} from '../lib/prospect';
import { useUI } from '../lib/ui';

const SAMPLE = { name: 'Padaria Pão Quente', segment: 'padarias', category: 'Padaria', city: 'Campinas', website: 'https://padariapaoquente.com.br', siteAnalysis: { hints: ['não parece adaptado para celular', 'não tem botão de WhatsApp para o cliente chamar'] } as any };

export function MessagesTab() {
  const { data: status } = useProspectStatus();
  const { data: templates = [], isLoading } = useTemplates();
  const { data: stats } = useMsgStats();
  const refresh = useProspectRefresh();
  const { toast } = useUI();
  const [edit, setEdit] = useState<Template | 'new' | null>(null);

  if (!status || isLoading) return <div className="skeleton" style={{ height: 200 }} />;
  const s = status.settings;
  const pct = stats ? Math.min(100, Math.round((stats.today / stats.dailyLimit) * 100)) : 0;

  return (
    <>
      <div className="card pad col" style={{ gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}><b>Envios de hoje</b><span className="small muted nums">{stats?.today ?? 0} / {stats?.dailyLimit ?? s.dailyLimit} · {stats?.week ?? 0} na semana</span></div>
        <div className="progress"><div style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--danger)' : pct >= 75 ? 'var(--warn)' : undefined }} /></div>
        <div className="row small muted" style={{ gap: 8, alignItems: 'flex-start' }}><ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>Para proteger seu WhatsApp, o envio é <b>um por vez</b> (o app abre a conversa com a mensagem pronta e você toca em enviar). Mande para poucos por dia, converse com quem responder e respeite quem pedir para parar (marque “Não quer receber”).</span></div>
      </div>

      <section className="section">
        <div className="section-head"><h2>Modelos de mensagem</h2><button className="btn sm primary" onClick={() => setEdit('new')}><Plus size={15} /> Novo</button></div>
        <div className="col" style={{ gap: 10 }}>
          {templates.map((t) => (
            <div key={t.id} className="card pad col" style={{ gap: 6 }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div><b>{t.name}</b><div><span className="badge accent" style={{ marginTop: 4 }}>{KIND_LABEL[t.kind]}</span></div></div>
                <div className="row"><button className="icon-btn" aria-label={`Editar ${t.name}`} onClick={() => setEdit(t)}><Pencil size={17} /></button>
                  <button className="icon-btn" style={{ color: 'var(--danger)' }} aria-label={`Apagar ${t.name}`} onClick={async () => { if (confirm(`Apagar o modelo “${t.name}”?`)) { await api(`/prospect/templates/${t.id}`, { method: 'DELETE' }); await refresh(); toast('Modelo apagado'); } }}><Trash2 size={17} /></button></div>
              </div>
              <p className="small muted" style={{ whiteSpace: 'pre-wrap', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{t.body}</p>
            </div>
          ))}
        </div>
      </section>

      <MyInfo settings={s} />
      {edit && <TemplateEditor template={edit === 'new' ? undefined : edit} settings={s} onClose={() => setEdit(null)} />}
    </>
  );
}

function MyInfo({ settings }: { settings: PSettings }) {
  const refresh = useProspectRefresh();
  const { toast } = useUI();
  const [f, setF] = useState(settings);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof PSettings, v: string | number) => setF((x) => ({ ...x, [k]: v }));

  async function save() {
    setBusy(true);
    try { await api('/prospect/settings', { method: 'PUT', body: f }); await refresh(); toast('Informações salvas'); }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Não foi possível salvar.', { kind: 'error' }); } finally { setBusy(false); }
  }

  return (
    <section className="section">
      <div className="section-head"><h2>Minhas informações</h2></div>
      <div className="card pad col" style={{ gap: 12 }}>
        <p className="small muted">Preenchem as variáveis dos modelos: {'{meu_nome}'}, {'{minha_empresa}'}, {'{oferta}'}, {'{preco}'} e {'{portfolio}'}.</p>
        <div className="grid2">
          <div className="field"><label htmlFor="mn">Seu nome</label><input id="mn" className="input" value={f.myName} onChange={(e) => set('myName', e.target.value)} placeholder="João" /></div>
          <div className="field"><label htmlFor="mc">Sua empresa</label><input id="mc" className="input" value={f.myCompany} onChange={(e) => set('myCompany', e.target.value)} placeholder="MX Sites" /></div>
        </div>
        <div className="field"><label htmlFor="mo">Sua oferta</label><textarea id="mo" className="textarea" value={f.offer} onChange={(e) => set('offer', e.target.value)} placeholder="Ex.: Crio seu site profissional em 7 dias, com botão de WhatsApp e aparecendo no Google." /></div>
        <div className="grid2">
          <div className="field"><label htmlFor="mp">Preço (texto livre)</label><input id="mp" className="input" value={f.price} onChange={(e) => set('price', e.target.value)} placeholder="R$ 69/mês" /></div>
          <div className="field"><label htmlFor="mf">Link do portfólio</label><input id="mf" className="input" type="url" value={f.portfolio} onChange={(e) => set('portfolio', e.target.value)} placeholder="https://" /></div>
        </div>
        <div className="grid2">
          <div className="field"><label htmlFor="ml">Limite de envios por dia</label><input id="ml" className="input" inputMode="numeric" value={f.dailyLimit} onChange={(e) => set('dailyLimit', Number(e.target.value.replace(/\D/g, '')) || 0)} /></div>
          <div className="field"><label htmlFor="mm">Limite de consultas ao Google por mês</label><input id="mm" className="input" inputMode="numeric" value={f.monthlyCap} onChange={(e) => set('monthlyCap', Number(e.target.value.replace(/\D/g, '')) || 0)} /></div>
        </div>
        <button className="btn primary sm" style={{ alignSelf: 'flex-start' }} onClick={save} disabled={busy || f.dailyLimit < 1 || f.monthlyCap < 1}>Salvar</button>
      </div>
    </section>
  );
}

function TemplateEditor({ template, settings, onClose }: { template?: Template; settings: PSettings; onClose: () => void }) {
  const refresh = useProspectRefresh();
  const { toast } = useUI();
  const [name, setName] = useState(template?.name ?? '');
  const [kind, setKind] = useState<TemplateKind>(template?.kind ?? 'custom');
  const [body, setBody] = useState(template?.body ?? '{saudacao}! Aqui é {assinatura}. ');
  const [error, setError] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  const preview = useMemo(() => renderTemplate(body, buildVars(SAMPLE, settings)), [body, settings]);

  function insert(key: string) {
    const el = ref.current;
    const tag = `{${key}}`;
    if (!el) return setBody((b) => b + tag);
    const [a, b2] = [el.selectionStart ?? body.length, el.selectionEnd ?? body.length];
    const next = body.slice(0, a) + tag + body.slice(b2);
    setBody(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + tag.length, a + tag.length); });
  }

  async function save() {
    if (!name.trim()) return setError('Dê um nome ao modelo.');
    if (body.trim().length < 5) return setError('Escreva a mensagem.');
    try {
      await api(template ? `/prospect/templates/${template.id}` : '/prospect/templates', { method: template ? 'PUT' : 'POST', body: { name: name.trim(), kind, body } });
      await refresh(); toast('Modelo salvo'); onClose();
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Não foi possível salvar.'); }
  }

  return (
    <Modal title={template ? 'Editar modelo' : 'Novo modelo'} onClose={onClose}
      footer={<><button className="btn grow" onClick={onClose}>Cancelar</button><button className="btn primary grow" onClick={save}>Salvar</button></>}>
      <div className="sheet-body">
        <div className="field"><label htmlFor="tn">Nome do modelo</label><input id="tn" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus={!template} /></div>
        <div className="field"><label htmlFor="tk">Usar automaticamente para</label>
          <select id="tk" className="select" value={kind} onChange={(e) => setKind(e.target.value as TemplateKind)}>{(Object.keys(KIND_LABEL) as TemplateKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></div>
        <div className="field"><label htmlFor="tb">Mensagem</label>
          <textarea id="tb" ref={ref} className="textarea" style={{ minHeight: 190, fontSize: 15 }} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} />
          <div className="xs faint" style={{ textAlign: 'right' }}>{body.length}/2000</div></div>
        <div className="field"><span className="label">Toque para inserir uma variável</span>
          <div className="chips">{VARIABLES.map((v) => <button key={v.key} type="button" className="chip" title={v.label} onClick={() => insert(v.key)}>{`{${v.key}}`}</button>)}</div></div>
        <div className="understood"><div className="k">Prévia (com uma empresa de exemplo)</div><p style={{ whiteSpace: 'pre-wrap', fontSize: 15 }}>{preview}</p></div>
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
