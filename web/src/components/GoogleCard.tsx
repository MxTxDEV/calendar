import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { CalendarSync, Check, Copy } from 'lucide-react';
import { Modal } from './Modal';
import { api, ApiError } from '../lib/api';
import { useUI } from '../lib/ui';

interface Status {
  configured: boolean;
  owner: boolean;
  redirectUri: string;
  connected: boolean;
  account: { email: string | null; status: 'ok' | 'needs_reauth' | 'error'; syncAllDay: boolean; canImport: boolean; lastSyncAt: string | null; lastError: string | null } | null;
}

export function GoogleCard() {
  const qc = useQueryClient();
  const { toast } = useUI();
  const [params, setParams] = useSearchParams();
  const { data: s } = useQuery({ queryKey: ['google'], queryFn: () => api<Status>('/google/status'), refetchInterval: (q) => (q.state.data?.connected ? 30_000 : false) });
  const [showSetup, setShowSetup] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [importing, setImporting] = useState(false);

  // retorno do Google (?google=ok | erro)
  useEffect(() => {
    const g = params.get('google');
    if (!g) return;
    if (g === 'ok') toast('Google Calendar conectado! Seus compromissos estão sendo enviados.');
    else toast(params.get('msg') ?? 'Não foi possível conectar ao Google.', { kind: 'error' });
    const p = new URLSearchParams(params);
    p.delete('google'); p.delete('msg');
    setParams(p, { replace: true });
    qc.invalidateQueries({ queryKey: ['google'] });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return null;
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : 'Algo deu errado.', { kind: 'error' });
  const refresh = () => qc.invalidateQueries({ queryKey: ['google'] });

  async function saveCreds() {
    setBusy(true);
    try {
      await api('/google/credentials', { method: 'POST', body: { clientId, clientSecret } });
      setClientSecret('');
      toast('Credenciais salvas. Agora toque em Conectar.');
      await refresh();
      setShowSetup(false);
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  async function connect() {
    setBusy(true);
    try {
      const r = await api<{ url: string }>('/google/connect', { method: 'POST', body: {} });
      window.location.href = r.url;
    } catch (e) { fail(e); setBusy(false); }
  }

  async function syncNow() {
    setBusy(true);
    try {
      const r = await api<{ result: { created: number; updated: number; deleted: number; error?: string } }>('/google/sync', { method: 'POST', body: {} });
      if (r.result.error) toast(r.result.error, { kind: 'error' });
      else toast(`Sincronizado: ${r.result.created} novos, ${r.result.updated} atualizados, ${r.result.deleted} removidos`);
      await refresh();
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  async function disconnect(deleteCalendar: boolean) {
    setBusy(true);
    try {
      await api('/google/disconnect', { method: 'POST', body: { deleteCalendar } });
      setConfirmOff(false);
      await refresh();
      toast(deleteCalendar ? 'Desconectado e eventos removidos' : 'Desconectado');
    } catch (e) { fail(e); } finally { setBusy(false); }
  }

  const a = s.account;
  const needsReauth = a?.status === 'needs_reauth';

  return (
    <>
      <h2 style={{ margin: '28px 0 10px' }}>Google Calendar</h2>
      <div className="card set-group">
        <div className="set-row" style={{ alignItems: 'flex-start' }}>
          <div className="row info" style={{ alignItems: 'flex-start', gap: 12 }}>
            <span style={{ width: 36, height: 36, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent)' }}><CalendarSync size={20} /></span>
            <div>
              <div style={{ fontWeight: 600 }}>{s.connected ? (needsReauth ? 'Reconexão necessária' : 'Conectado') : 'Sincronizar compromissos'}</div>
              <div className="small muted">
                {s.connected
                  ? <>Enviando para o calendário <b>“MyDay”</b>{a?.email ? <> de {a.email}</> : null}. {a?.lastSyncAt ? `Última sincronização: ${new Date(a.lastSyncAt).toLocaleString('pt-BR')}.` : 'Aguardando a primeira sincronização.'}</>
                  : 'Cada lembrete vira um evento no seu Google Calendar (com cor pela urgência), e edições e exclusões acompanham. O MyDay só enxerga o calendário que ele mesmo cria.'}
              </div>
              {a?.lastError && <div className="small error-text" style={{ marginTop: 4 }}>{a.lastError.slice(0, 160)}</div>}
            </div>
          </div>
        </div>

        {!s.connected && s.configured && (
          <div className="set-row"><span className="small muted">Credenciais do Google configuradas.</span><button className="btn primary sm" onClick={connect} disabled={busy}>Conectar Google Calendar</button></div>
        )}

        {s.connected && (
          <>
            <div className="set-row">
              <div className="info"><div style={{ fontWeight: 550 }}>Incluir lembretes sem horário</div><div className="small muted">Aparecem como eventos de dia inteiro</div></div>
              <button type="button" role="switch" aria-checked={a!.syncAllDay} aria-label="Sincronizar lembretes sem horário" className="switch"
                onClick={async () => { try { await api('/google/settings', { method: 'PATCH', body: { syncAllDay: !a!.syncAllDay } }); await refresh(); } catch (e) { fail(e); } }} />
            </div>
            <div className="set-row">
              <div className="info">
                <div style={{ fontWeight: 550 }}>Importar eventos que já estão no Google</div>
                <div className="small muted">{a!.canImport ? 'Traz de hoje até 12 meses à frente, inclusive repetições.' : 'Precisa de uma permissão extra, só de leitura, para ver seus calendários.'}</div>
              </div>
              {a!.canImport
                ? <button className="btn sm" onClick={() => setImporting(true)}>Importar…</button>
                : <button className="btn sm primary" onClick={connect} disabled={busy}>Autorizar leitura</button>}
            </div>
            <div className="set-row" style={{ flexWrap: 'wrap', justifyContent: 'flex-start' }}>
              {needsReauth && <button className="btn primary sm" onClick={connect} disabled={busy}>Reconectar</button>}
              <button className="btn sm" onClick={syncNow} disabled={busy || needsReauth}>Sincronizar agora</button>
              <button className="btn sm danger" onClick={() => setConfirmOff(true)}>Desconectar</button>
            </div>
          </>
        )}

        {s.owner && !s.connected && (
          <div className="set-row" style={{ display: 'block' }}>
            <button className="btn ghost sm" style={{ paddingLeft: 0 }} onClick={() => setShowSetup((v) => !v)}>{s.configured ? 'Trocar credenciais' : 'Primeiro passo: criar as credenciais no Google'} {showSetup ? '▴' : '▾'}</button>
            {(showSetup || !s.configured) && (
              <div className="col small" style={{ gap: 12, marginTop: 8 }}>
                <ol className="steps">
                  <li><span>Abra <b>console.cloud.google.com</b>, crie um projeto (ex.: “MyDay”) e, em <b>APIs e serviços › Biblioteca</b>, ative a <b>Google Calendar API</b>.</span></li>
                  <li><span>Em <b>Tela de permissão OAuth</b>: tipo <b>Externo</b>, nome “MyDay”, seu e-mail. Em <b>Acesso a dados</b>, adicione o escopo <code>…/auth/calendar.app.created</code>. Depois toque em <b>Publicar app</b> (evita a autorização expirar em 7 dias; o Google mostrará “app não verificado”: <i>Avançado › continuar</i>).</span></li>
                  <li><span>Em <b>Credenciais › Criar credenciais › ID do cliente OAuth › Aplicativo da Web</b>, adicione este <b>URI de redirecionamento autorizado</b>:
                    <div className="row" style={{ marginTop: 6 }}>
                      <input className="input" readOnly value={s.redirectUri} onFocus={(e) => e.currentTarget.select()} aria-label="URI de redirecionamento" />
                      <button className="btn sm" onClick={() => { void navigator.clipboard?.writeText(s.redirectUri).then(() => toast('URI copiado')); }}><Copy size={14} /></button>
                    </div></span></li>
                  <li><span>Cole abaixo o <b>ID do cliente</b> e a <b>chave secreta</b> gerados:</span></li>
                </ol>
                <input className="input" placeholder="ID do cliente (…apps.googleusercontent.com)" value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" aria-label="ID do cliente" />
                <input className="input" type="password" placeholder="Chave secreta do cliente" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="off" aria-label="Chave secreta" />
                <button className="btn primary sm" style={{ alignSelf: 'flex-start' }} onClick={saveCreds} disabled={busy || clientId.length < 10 || clientSecret.length < 8}><Check size={14} /> Salvar credenciais</button>
              </div>
            )}
          </div>
        )}
        {!s.owner && !s.configured && <div className="set-row"><span className="small muted">Apenas o dono da instalação pode configurar o Google Calendar.</span></div>}
      </div>

      {importing && <ImportDialog onClose={() => setImporting(false)} />}

      {confirmOff && (
        <Modal title="Desconectar o Google Calendar?" onClose={() => setConfirmOff(false)}>
          <div className="sheet-body">
            <p className="muted small">Você pode manter os eventos já enviados (eles ficam no calendário “MyDay” do Google, mas deixam de ser atualizados) ou apagá-los junto com o calendário.</p>
            <div className="col">
              <button className="btn block danger" disabled={busy} onClick={() => disconnect(true)}>Desconectar e apagar os eventos</button>
              <button className="btn block" disabled={busy} onClick={() => disconnect(false)}>Só desconectar</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

interface Cal { id: string; name: string; primary: boolean; color: string | null }
interface ImportResult { imported: number; series: number; expanded: number; skippedExisting: number; skippedOther: number; calendars: number }

function ImportDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useUI();
  const { data, error, isLoading } = useQuery({ queryKey: ['google-calendars'], queryFn: () => api<{ calendars: Cal[] }>('/google/calendars').then((r) => r.calendars), retry: false });
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [err, setErr] = useState('');

  const selected = picked ?? (data ?? []).filter((c) => c.primary).map((c) => c.id);
  const toggle = (id: string) => setPicked(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  async function run() {
    setBusy(true); setErr('');
    try {
      const r = await api<{ result: ImportResult }>('/google/import', { method: 'POST', body: { calendarIds: selected } });
      setResult(r.result);
      for (const k of ['reminders', 'occ', 'dashboard', 'categories']) qc.invalidateQueries({ queryKey: [k] });
      toast(r.result.imported ? `${r.result.imported} importados do Google Calendar` : 'Nada novo para importar');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Não foi possível importar.');
    } finally { setBusy(false); }
  }

  return (
    <Modal title="Importar do Google Calendar" onClose={onClose}
      footer={result ? <button className="btn primary grow" onClick={onClose}>Concluir</button> : (
        <><button className="btn grow" onClick={onClose}>Cancelar</button>
          <button className="btn primary grow" onClick={run} disabled={busy || !selected.length}>{busy ? 'Importando…' : 'Importar'}</button></>)}>
      <div className="sheet-body">
        {result ? (
          <div className="col" style={{ gap: 10 }}>
            <p><b>{result.imported}</b> {result.imported === 1 ? 'lembrete importado' : 'lembretes importados'}{result.series ? <>, sendo <b>{result.series}</b> {result.series === 1 ? 'repetição' : 'repetições'}</> : null}.</p>
            {result.expanded > 0 && <p className="small muted">{result.expanded} ocorrências de eventos repetitivos complexos foram trazidas como lembretes avulsos dos próximos 90 dias.</p>}
            {result.skippedExisting > 0 && <p className="small muted">{result.skippedExisting} já tinham sido importados antes.</p>}
            {result.skippedOther > 0 && <p className="small muted">{result.skippedOther} ignorados (recusados, cancelados ou fora do período).</p>}
            <p className="small">Eles estão na lista <b>“Google Calendar”</b>, na tela Lembretes. Já recebem notificações. Não são reenviados ao calendário MyDay, para você não ver tudo em dobro.</p>
          </div>
        ) : isLoading ? <div className="skeleton" style={{ height: 120 }} />
        : error ? <p className="error-text">{error instanceof ApiError ? error.message : 'Não foi possível listar seus calendários.'}</p>
        : (
          <>
            <p className="small muted">Escolha de quais calendários trazer os eventos (de hoje até 12 meses à frente). Dá para importar de novo depois: o que já veio não duplica.</p>
            <div className="group">
              {(data ?? []).map((c) => (
                <label key={c.id} className="list-row" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={selected.includes(c.id)} onChange={() => toggle(c.id)} style={{ width: 20, height: 20 }} />
                  <span className="dot" style={{ background: c.color ?? 'var(--accent)' }} />
                  <span className="name" style={{ fontSize: 16 }}>{c.name}{c.primary ? ' (principal)' : ''}</span>
                </label>
              ))}
            </div>
            {err && <p className="error-text" role="alert">{err}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
