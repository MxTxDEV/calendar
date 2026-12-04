import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Calculator, CalendarClock, ChevronRight, Plus, Search, TrendingUp, Users as UsersIcon } from 'lucide-react';
import { ClientForm, SystemForm } from '../components/FinanceForms';
import { STATUS_META, STATUS_ORDER, useClients, useFinance, useSystems } from '../lib/finance';
import { fmtBRL, fmtBRLShort, monthLabel, parseBRL } from '../lib/money';
import type { SystemRow } from '../lib/types';

type Tab = 'resumo' | 'clientes' | 'sistemas';

export function FinancePage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('aba') as Tab) || 'resumo';
  const setTab = (t: Tab) => setParams({ aba: t }, { replace: true });
  const [newClient, setNewClient] = useState(false);
  const [newSystem, setNewSystem] = useState(false);

  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">Clientes e faturamento</div><h1>Financeiro</h1></div>
        <div className="row">
          <button className="btn sm" onClick={() => setNewClient(true)}><Plus size={15} /> Cliente</button>
          <button className="btn primary sm" onClick={() => setNewSystem(true)}><Plus size={15} /> Sistema</button>
        </div>
      </div>
      <div className="seg" role="tablist" style={{ width: '100%', marginBottom: 16 }}>
        {([['resumo', 'Resumo'], ['clientes', 'Clientes'], ['sistemas', 'Sistemas']] as const).map(([k, l]) => (
          <button key={k} className={`grow ${tab === k ? 'on' : ''}`} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'resumo' && <Summary onNewSystem={() => setNewSystem(true)} />}
      {tab === 'clientes' && <ClientsTab onNew={() => setNewClient(true)} />}
      {tab === 'sistemas' && <SystemsTab onNew={() => setNewSystem(true)} />}
      {newClient && <ClientForm onClose={() => setNewClient(false)} />}
      {newSystem && <SystemForm onClose={() => setNewSystem(false)} />}
    </>
  );
}

/* ---------------- Resumo ---------------- */
function Summary({ onNewSystem }: { onNewSystem: () => void }) {
  const [leads, setLeads] = useState(false);
  const { data: s, isLoading } = useFinance(leads);
  const [qty, setQty] = useState('1');
  const [val, setVal] = useState('100');

  if (isLoading || !s) return <div className="skeleton" style={{ height: 260 }} />;
  const empty = s.byStatus.active + s.byStatus.building + s.byStatus.lead + s.byStatus.paused + s.byStatus.cancelled === 0;
  const max = Math.max(1, ...s.forecast.map((m) => m.total));
  const extra = Math.max(0, Math.floor(Number(qty) || 0)) * parseBRL(val);

  return (
    <>
      <div className="card hero">
        <div className="eyebrow">Faturamento mensal (sistemas no ar)</div>
        <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: '-0.03em' }} className="nums">{fmtBRL(s.mrr)}</div>
        <div className="row small muted" style={{ gap: 14, flexWrap: 'wrap' }}>
          <span>{s.activeSystems} {s.activeSystems === 1 ? 'sistema' : 'sistemas'} no ar</span>
          <span>{s.clientsTotal} {s.clientsTotal === 1 ? 'cliente' : 'clientes'}</span>
          {s.averageTicket > 0 && <span>ticket médio {fmtBRLShort(s.averageTicket)}</span>}
        </div>
        {empty && <button className="btn primary sm" style={{ alignSelf: 'flex-start' }} onClick={onNewSystem}>Cadastrar o primeiro sistema</button>}
      </div>

      <div className="stats" style={{ marginTop: 12 }}>
        <div className="card stat"><div className="num nums" style={{ fontSize: 22 }}>{fmtBRLShort(s.annual)}</div><div className="lbl">Projeção anual (×12)</div></div>
        <div className="card stat"><div className="num nums" style={{ fontSize: 22, color: 'var(--warn)' }}>{fmtBRLShort(s.building)}</div><div className="lbl">Em desenvolvimento (a entrar)</div></div>
        <div className="card stat"><div className="num nums" style={{ fontSize: 22, color: 'var(--accent)' }}>{fmtBRLShort(s.leads)}</div><div className="lbl">Propostas em aberto</div></div>
        {s.cost > 0
          ? <div className="card stat"><div className="num nums" style={{ fontSize: 22, color: 'var(--success)' }}>{fmtBRLShort(s.profit)}</div><div className="lbl">Lucro mensal (após custos)</div></div>
          : <div className="card stat"><div className="num nums" style={{ fontSize: 22 }}>{s.clientsActive}</div><div className="lbl">Clientes ativos</div></div>}
      </div>

      <section className="section">
        <div className="section-head">
          <h2 className="row"><TrendingUp size={19} /> Previsão dos próximos 12 meses</h2>
        </div>
        <div className="card pad">
          <div className="row small" style={{ justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap' }}>
            <span className="muted">Total previsto: <b className="nums" style={{ color: 'var(--text)' }}>{fmtBRL(s.forecastTotal)}</b></span>
            <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={leads} onChange={(e) => setLeads(e.target.checked)} /> Incluir propostas</label>
          </div>
          <div className="fchart" role="img" aria-label="Previsão de faturamento por mês">
            {s.forecast.map((m) => (
              <div key={m.month} className="fbar" title={`${monthLabel(m.month)} · recorrente ${fmtBRL(m.recurring)}${m.setup ? ` · implantação ${fmtBRL(m.setup)}` : ''}`}>
                <div className="fbar-val nums">{m.total ? fmtBRLShort(m.total).replace('R$', '').trim() : ''}</div>
                <div className="fbar-col">
                  <div className="fbar-setup" style={{ height: `${(m.setup / max) * 100}%` }} />
                  <div className="fbar-rec" style={{ height: `${(m.recurring / max) * 100}%` }} />
                </div>
                <div className="fbar-lbl">{monthLabel(m.month)}</div>
              </div>
            ))}
          </div>
          <div className="row xs muted" style={{ gap: 14, marginTop: 8 }}>
            <span className="row" style={{ gap: 5 }}><i className="dot" style={{ background: 'var(--accent)' }} /> Mensalidades</span>
            <span className="row" style={{ gap: 5 }}><i className="dot" style={{ background: 'var(--warn)' }} /> Implantação (valor único)</span>
          </div>
          <p className="xs faint" style={{ marginTop: 8 }}>Conta só sistemas “No ar”, mais os “Em desenvolvimento” que tenham data de início da cobrança{leads ? ' e as propostas (a partir do mês seguinte)' : ''}. Pausados e cancelados ficam de fora.</p>
        </div>
      </section>

      <section className="section">
        <div className="section-head"><h2 className="row"><Calculator size={19} /> Simulador</h2></div>
        <div className="card pad col" style={{ gap: 12 }}>
          <p className="small muted">E se eu fechar mais sistemas? Veja quanto muda o faturamento.</p>
          <div className="grid2">
            <div className="field"><label htmlFor="q">Quantos sistemas</label><input id="q" className="input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} /></div>
            <div className="field"><label htmlFor="v">Valor mensal de cada (R$)</label><input id="v" className="input" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} /></div>
          </div>
          <div className="understood">
            <div className="row" style={{ justifyContent: 'space-between' }}><span className="muted">Acréscimo por mês</span><b className="nums">+ {fmtBRL(extra)}</b></div>
            <div className="row" style={{ justifyContent: 'space-between' }}><span className="muted">Faturamento mensal passaria a</span><b className="nums">{fmtBRL(s.mrr + extra)}</b></div>
            <div className="row" style={{ justifyContent: 'space-between' }}><span className="muted">Projeção anual passaria a</span><b className="nums">{fmtBRL((s.mrr + extra) * 12)}</b></div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head"><h2>Por andamento</h2></div>
        <div className="group">
          {STATUS_ORDER.map((st) => (
            <div key={st} className="list-row" style={{ cursor: 'default' }}>
              <span className="dot" style={{ background: STATUS_META[st].color }} />
              <span className="name" style={{ fontSize: 16 }}>{STATUS_META[st].label}</span>
              <span className="count nums">{s.byStatus[st]}</span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

/* ---------------- Clientes ---------------- */
function ClientsTab({ onNew }: { onNew: () => void }) {
  const { data = [], isLoading } = useClients();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? data.filter((c) => `${c.name} ${c.phone ?? ''} ${c.company ?? ''}`.toLowerCase().includes(t)) : data;
  }, [q, data]);

  return (
    <>
      <div className="search"><Search size={17} /><input className="input" type="search" placeholder="Buscar cliente, telefone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cliente" /></div>
      {isLoading ? <div className="skeleton" style={{ height: 120 }} /> : list.length === 0 ? (
        <div className="group"><div className="empty"><div className="ico"><UsersIcon size={22} /></div><b>{data.length ? 'Nada encontrado' : 'Nenhum cliente ainda'}</b>
          <p className="small">Só o nome é obrigatório. Telefone e o resto você preenche quando quiser.</p>
          {!data.length && <button className="btn primary sm" style={{ marginTop: 12 }} onClick={onNew}>Cadastrar cliente</button>}</div></div>
      ) : (
        <div className="group">
          {list.map((c) => (
            <button key={c.id} className="list-row" onClick={() => nav(`/clientes/${c.id}`)}>
              <span className="ico" style={{ background: c.status === 'active' ? 'var(--accent)' : 'var(--text-3)' }}><b>{c.name.charAt(0).toUpperCase()}</b></span>
              <span className="name">{c.name}
                <div className="xs muted">{[c.phone, c.company].filter(Boolean).join(' · ') || 'Sem telefone'}
                  {c.nextFollowup && <span className="row" style={{ display: 'inline-flex', gap: 3, marginLeft: 8, color: 'var(--warn)' }}><CalendarClock size={11} /> pós-venda {c.nextFollowup.split('-').reverse().slice(0, 2).join('/')}</span>}</div></span>
              <span className="count nums" style={{ color: c.mrr ? 'var(--success)' : undefined, fontSize: 15 }}>{c.mrr ? `${fmtBRLShort(c.mrr)}/mês` : ''}</span>
              <ChevronRight size={18} color="var(--text-3)" />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/* ---------------- Sistemas ---------------- */
function SystemsTab({ onNew }: { onNew: () => void }) {
  const { data = [], isLoading } = useSystems();
  const [edit, setEdit] = useState<SystemRow | null>(null);

  if (isLoading) return <div className="skeleton" style={{ height: 120 }} />;
  if (!data.length) return <div className="group"><div className="empty"><b>Nenhum sistema cadastrado</b><p className="small">Cadastre o que você vendeu: nome, valor mensal e como está.</p><button className="btn primary sm" style={{ marginTop: 12 }} onClick={onNew}>Cadastrar sistema</button></div></div>;

  return (
    <>
      {STATUS_ORDER.map((st) => {
        const items = data.filter((s) => s.status === st);
        if (!items.length) return null;
        const total = items.reduce((a, s) => a + s.monthlyValue, 0);
        return (
          <div key={st} style={{ marginBottom: 6 }}>
            <div className="group-title row" style={{ justifyContent: 'space-between', color: STATUS_META[st].color }}>
              <span className="row" style={{ gap: 6 }}><i className="dot" style={{ background: STATUS_META[st].color }} />{STATUS_META[st].label} · {items.length}</span>
              <span className="nums">{fmtBRLShort(total)}/mês</span>
            </div>
            <div className="group">
              {items.map((s) => (
                <button key={s.id} className="list-row" onClick={() => setEdit(s)}>
                  <span className="name">{s.name}<div className="xs muted">{s.clientName ?? 'Sem cliente'}{s.setupValue ? ` · implantação ${fmtBRLShort(s.setupValue)}` : ''}</div></span>
                  <span className="count nums" style={{ fontSize: 15 }}>{fmtBRLShort(s.monthlyValue)}/mês</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {edit && <SystemForm system={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
