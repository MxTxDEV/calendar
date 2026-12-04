import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CalendarPlus, ChevronLeft, Mail, MessageCircle, Pencil, Phone, Plus, Trash2 } from 'lucide-react';
import { ClientForm, FollowupSheet, SystemForm } from '../components/FinanceForms';
import { ConfirmDialog } from '../components/Modal';
import { ReminderRow } from '../components/ReminderRow';
import { useCategoryMap, useToggleDone } from '../lib/hooks';
import { STATUS_META, useClient, useFinanceMutations } from '../lib/finance';
import { fmtBRL, fmtBRLShort, whatsappLink } from '../lib/money';
import { useSettings } from '../lib/queries';
import { todayIn } from '../lib/dates';
import type { SystemRow } from '../lib/types';
import { useUI } from '../lib/ui';

export function ClientDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { data, isLoading, error } = useClient(id);
  const { data: settings } = useSettings();
  const { deleteClient } = useFinanceMutations();
  const cats = useCategoryMap();
  const toggle = useToggleDone();
  const { openView, toast } = useUI();
  const [edit, setEdit] = useState(false);
  const [sys, setSys] = useState<SystemRow | 'new' | null>(null);
  const [follow, setFollow] = useState(false);
  const [del, setDel] = useState(false);
  const today = todayIn(settings?.timezone ?? 'America/Sao_Paulo');

  if (isLoading) return <div className="skeleton" style={{ height: 300 }} />;
  if (error || !data) return <div className="group"><div className="empty">Cliente não encontrado. <Link to="/financeiro?aba=clientes">Voltar</Link></div></div>;
  const { client: c, systems, followups } = data;
  const open = followups.filter((f) => f.status !== 'done');
  const done = followups.filter((f) => f.status === 'done');
  const total = systems.filter((s) => s.status === 'active').reduce((a, s) => a + s.monthlyValue, 0);

  return (
    <>
      <Link to="/financeiro?aba=clientes" className="backlink"><ChevronLeft size={24} /> Clientes</Link>
      <div className="page-head" style={{ alignItems: 'center' }}>
        <div><h1>{c.name}</h1>{c.company && <div className="muted">{c.company}</div>}</div>
        <div className="row">
          <button className="icon-btn" aria-label="Editar" onClick={() => setEdit(true)}><Pencil size={19} /></button>
          <button className="icon-btn" style={{ color: 'var(--danger)' }} aria-label="Apagar cliente" onClick={() => setDel(true)}><Trash2 size={19} /></button>
        </div>
      </div>

      <div className="row" style={{ flexWrap: 'wrap', marginBottom: 14 }}>
        {c.phone && <a className="btn sm" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}><Phone size={15} /> Ligar</a>}
        {c.phone && <a className="btn sm" href={whatsappLink(c.phone)} target="_blank" rel="noreferrer"><MessageCircle size={15} /> WhatsApp</a>}
        {c.email && <a className="btn sm" href={`mailto:${c.email}`}><Mail size={15} /> E-mail</a>}
        {!c.phone && !c.email && <span className="small muted">Sem telefone ou e-mail — toque no lápis para adicionar.</span>}
      </div>
      {c.phone && <p className="small muted" style={{ marginTop: -6, marginBottom: 12 }}>{c.phone}{c.email ? ` · ${c.email}` : ''}</p>}
      {c.notes && <div className="card pad small" style={{ marginBottom: 14, whiteSpace: 'pre-wrap' }}>{c.notes}</div>}

      <div className="card hero" style={{ marginBottom: 0 }}>
        <div className="eyebrow">Paga por mês (sistemas no ar)</div>
        <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.02em' }} className="nums">{fmtBRL(total)}</div>
        <div className="small muted">{fmtBRL(total * 12)} por ano · {systems.length} {systems.length === 1 ? 'sistema' : 'sistemas'}</div>
      </div>

      <section className="section">
        <div className="section-head"><h2>Sistemas</h2><button className="btn sm" onClick={() => setSys('new')}><Plus size={15} /> Adicionar</button></div>
        <div className="group">
          {systems.length === 0 && <div className="empty small">Nenhum sistema vendido para este cliente ainda.</div>}
          {systems.map((s) => (
            <button key={s.id} className="list-row" onClick={() => setSys(s)}>
              <span className="dot" style={{ background: STATUS_META[s.status].color }} />
              <span className="name">{s.name}<div className="xs muted">{STATUS_META[s.status].label}{s.setupValue ? ` · implantação ${fmtBRLShort(s.setupValue)}` : ''}</div></span>
              <span className="count nums" style={{ fontSize: 15 }}>{fmtBRLShort(s.monthlyValue)}/mês</span>
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-head"><h2>Pós-venda</h2><button className="btn primary sm" onClick={() => setFollow(true)}><CalendarPlus size={15} /> Agendar</button></div>
        <div className="group">
          {open.length === 0 && <div className="empty small">Nada agendado. Agende para tirar dúvidas e acompanhar o sistema.</div>}
          {open.map((f, i) => <ReminderRow key={f.id} index={i} task={f} today={today} showDate category={f.categoryId ? cats.get(f.categoryId) : undefined} onOpen={() => openView(f)} onToggle={() => toggle(f)} />)}
        </div>
        {done.length > 0 && (<><div className="group-title">Concluídos</div><div className="group">{done.slice(0, 10).map((f, i) => <ReminderRow key={f.id} index={i} task={f} today={today} showDate onOpen={() => openView(f)} onToggle={() => toggle(f)} />)}</div></>)}
      </section>

      {edit && <ClientForm client={c} onClose={() => setEdit(false)} />}
      {sys && <SystemForm system={sys === 'new' ? undefined : sys} clientId={c.id} onClose={() => setSys(null)} />}
      {follow && <FollowupSheet client={c} systems={systems} onClose={() => setFollow(false)} />}
      {del && <ConfirmDialog title="Apagar cliente?" text={`“${c.name}” e os ${systems.length} sistema(s) cadastrados nele serão removidos. Os lembretes de pós-venda continuam na agenda.`} confirmLabel="Apagar" danger onClose={() => setDel(false)}
        onConfirm={async () => { await deleteClient.mutateAsync(c.id); toast('Cliente apagado'); nav('/financeiro?aba=clientes'); }} />}
    </>
  );
}
