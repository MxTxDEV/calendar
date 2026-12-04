import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Copy, Plus, Trash2, Workflow } from 'lucide-react';
import { ConfirmDialog, Modal } from '../components/Modal';
import { FlowCanvas } from '../components/FlowCanvas';
import { TemplateList } from '../components/FlowDialogs';
import { api, ApiError } from '../lib/api';
import { type FlowData } from '../lib/flow';
import { TEMPLATES } from '../lib/flowTemplates';
import { useUI } from '../lib/ui';

interface Item { id: string; name: string; updatedAt: string; nodeCount: number }

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'agora';
  if (m < 60) return `há ${m} min`;
  if (m < 1440) return `há ${Math.round(m / 60)} h`;
  return new Date(iso).toLocaleDateString('pt-BR');
};

export function FlowsPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { toast } = useUI();
  const { data, isLoading } = useQuery({ queryKey: ['workflows'], queryFn: () => api<{ workflows: Item[] }>('/workflows').then((r) => r.workflows) });
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [tpl, setTpl] = useState('my-routine');
  const [q, setQ] = useState('');
  const [del, setDel] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const t = TEMPLATES.find((x) => x.key === tpl)!;
      const r = await api<{ workflow: { id: string } }>('/workflows', { method: 'POST', body: { name: name.trim() || t.name, data: t.data() } });
      qc.invalidateQueries({ queryKey: ['workflows'] });
      nav(`/fluxos/${r.workflow.id}`);
    } catch (e) { toast(e instanceof ApiError ? e.message : 'Não foi possível criar.', { kind: 'error' }); setBusy(false); }
  }

  async function duplicate(i: Item) {
    try { await api(`/workflows/${i.id}/duplicate`, { method: 'POST', body: {} }); qc.invalidateQueries({ queryKey: ['workflows'] }); toast('Fluxo duplicado'); }
    catch (e) { toast(e instanceof ApiError ? e.message : 'Falha ao duplicar.', { kind: 'error' }); }
  }

  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">Quadro de ideias e processos</div><h1>Fluxos</h1></div>
        <button className="btn primary" onClick={() => { setName(''); setQ(''); setCreating(true); }}><Plus size={18} /> Novo fluxo</button>
      </div>

      {isLoading ? <div className="skeleton" style={{ height: 120 }} /> : !data?.length ? (
        <div className="group"><div className="empty"><div className="ico"><Workflow size={22} /></div><b>Nenhum fluxo ainda</b>
          <p className="small">Monte o caminho do dinheiro: do anúncio até o lucro, ligando ícones com setas.</p>
          <button className="btn primary sm" style={{ marginTop: 12 }} onClick={() => setCreating(true)}>Criar o primeiro</button></div></div>
      ) : (
        <div className="group">
          {data.map((i) => (
            <div key={i.id} className="list-row" style={{ cursor: 'pointer' }} onClick={() => nav(`/fluxos/${i.id}`)}>
              <span className="ico" style={{ background: 'var(--accent)' }}><Workflow size={17} /></span>
              <span className="name">{i.name}<div className="xs muted">{i.nodeCount} {i.nodeCount === 1 ? 'bloco' : 'blocos'} · {ago(i.updatedAt)}</div></span>
              <button className="icon-btn" aria-label="Duplicar" onClick={(e) => { e.stopPropagation(); void duplicate(i); }}><Copy size={17} /></button>
              <button className="icon-btn" style={{ color: 'var(--danger)' }} aria-label="Apagar" onClick={(e) => { e.stopPropagation(); setDel(i); }}><Trash2 size={17} /></button>
              <ChevronRight size={18} color="var(--text-3)" />
            </div>
          ))}
        </div>
      )}

      {creating && (
        <Modal title="Novo fluxo" onClose={() => setCreating(false)}
          footer={<><button className="btn grow" onClick={() => setCreating(false)}>Cancelar</button><button className="btn primary grow" onClick={create} disabled={busy}>{busy ? 'Criando…' : 'Criar'}</button></>}>
          <div className="sheet-body">
            <div className="field"><label htmlFor="fn">Nome</label><input id="fn" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Caminho do dinheiro" autoFocus /></div>
            <div className="field">
              <span className="label">Começar com</span>
              <input className="input" placeholder="Buscar: rotina, venda, ligar, conteúdo…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar modelo" />
              <TemplateList list={TEMPLATES.filter((t) => !q.trim() || `${t.name} ${t.description} ${t.group}`.toLowerCase().includes(q.trim().toLowerCase()))} sel={tpl} setSel={setTpl} />
            </div>
          </div>
        </Modal>
      )}
      {del && <ConfirmDialog title="Apagar fluxo?" text={`“${del.name}” será removido permanentemente.`} confirmLabel="Apagar" danger onClose={() => setDel(null)}
        onConfirm={async () => { try { await api(`/workflows/${del.id}`, { method: 'DELETE' }); qc.invalidateQueries({ queryKey: ['workflows'] }); setDel(null); toast('Fluxo apagado'); } catch (e) { toast(e instanceof ApiError ? e.message : 'Falha ao apagar.', { kind: 'error' }); } }} />}
    </>
  );
}

type SaveState = 'saved' | 'saving' | 'error';

export function FlowEditorPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const { data, error, isLoading } = useQuery({
    queryKey: ['workflow', id], queryFn: () => api<{ workflow: { id: string; name: string; data: FlowData } }>(`/workflows/${id}`).then((r) => r.workflow),
    staleTime: Infinity, refetchOnWindowFocus: false,
  });
  const [name, setName] = useState('');
  const [state, setState] = useState<SaveState>('saved');
  const pending = useRef<FlowData | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => { if (data) setName(data.name); }, [data]);

  const flush = async (keepalive = false) => {
    const d = pending.current;
    if (!d) return;
    pending.current = null;
    setState('saving');
    try {
      if (keepalive) await fetch(`/api/workflows/${id}`, { method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: d }) });
      else await api(`/workflows/${id}`, { method: 'PUT', body: { data: d } });
      setState('saved');
      qc.invalidateQueries({ queryKey: ['workflows'] });
    } catch { pending.current = pending.current ?? d; setState('error'); }
  };

  const onChange = (d: FlowData) => {
    pending.current = d;
    setState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 1200);
  };

  // salva ao sair da tela ou esconder a aba
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') { clearTimeout(timer.current); void flush(true); } };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide as any);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide as any);
      clearTimeout(timer.current);
      void flush(true);
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function rename() {
    const n = name.trim();
    if (!n || n === data?.name) return;
    try { await api(`/workflows/${id}`, { method: 'PUT', body: { name: n } }); qc.invalidateQueries({ queryKey: ['workflows'] }); } catch { /* mantém o texto local */ }
  }

  if (isLoading) return <div className="skeleton" style={{ height: 400 }} />;
  if (error || !data) return <div className="group"><div className="empty">Fluxo não encontrado. <Link to="/fluxos">Voltar</Link></div></div>;

  return (
    <div className="flow-page">
      <div className="flow-head">
        <Link to="/fluxos" className="icon-btn" aria-label="Voltar"><ChevronLeft size={24} /></Link>
        <input className="flow-name" value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} aria-label="Nome do fluxo" maxLength={120} />
        <span className={`flow-state ${state}`}>{state === 'saved' ? 'Salvo ✓' : state === 'saving' ? 'Salvando…' : <button className="btn sm danger" onClick={() => void flush()}>Falhou — tentar de novo</button>}</span>
      </div>
      <FlowCanvas key={id} flowId={id} initial={data.data} onChange={onChange} />
    </div>
  );
}
