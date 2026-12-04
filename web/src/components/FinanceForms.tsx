import { useState } from 'react';
import { Modal } from './Modal';
import { ApiError } from '../lib/api';
import { STATUS_META, STATUS_ORDER, useClients, useFinanceMutations } from '../lib/finance';
import { fmtBRL, parseBRL } from '../lib/money';
import type { Client, SystemRow, SystemStatus } from '../lib/types';
import { useUI } from '../lib/ui';

const moneyStr = (n: number) => (n ? String(n).replace('.', ',') : '');

/* ---------------- Cliente (só o nome é obrigatório) ---------------- */
export function ClientForm({ client, onClose, onSaved }: { client?: Client; onClose: () => void; onSaved?: (c: Client) => void }) {
  const { saveClient } = useFinanceMutations();
  const { toast } = useUI();
  const [name, setName] = useState(client?.name ?? '');
  const [phone, setPhone] = useState(client?.phone ?? '');
  const [email, setEmail] = useState(client?.email ?? '');
  const [company, setCompany] = useState(client?.company ?? '');
  const [notes, setNotes] = useState(client?.notes ?? '');
  const [error, setError] = useState('');

  async function save() {
    if (!name.trim()) return setError('Informe o nome do cliente.');
    try {
      const r = await saveClient.mutateAsync({ id: client?.id, data: { name: name.trim(), phone: phone.trim(), email: email.trim(), company: company.trim(), notes } });
      toast(client ? 'Cliente atualizado' : 'Cliente cadastrado');
      onSaved?.(r.client);
      onClose();
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Não foi possível salvar.'); }
  }

  return (
    <Modal title={client ? 'Editar cliente' : 'Novo cliente'} onClose={onClose}
      footer={<><button className="btn grow" onClick={onClose}>Cancelar</button><button className="btn primary grow" onClick={save} disabled={saveClient.isPending}>Salvar</button></>}>
      <form className="sheet-body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="cn">Nome *</label><input id="cn" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!client} placeholder="Nome do cliente" maxLength={120} /></div>
        <div className="field"><label htmlFor="cp">Telefone <span className="faint">(opcional)</span></label><input id="cp" className="input" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(11) 90000-0000" /></div>
        <div className="field"><label htmlFor="cc">Empresa <span className="faint">(opcional)</span></label><input id="cc" className="input" value={company} onChange={(e) => setCompany(e.target.value)} /></div>
        <div className="field"><label htmlFor="ce">E-mail <span className="faint">(opcional)</span></label><input id="ce" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="field"><label htmlFor="cno">Observações <span className="faint">(opcional)</span></label><textarea id="cno" className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Como conheceu, preferências, combinados…" /></div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/* ---------------- Sistema vendido ---------------- */
export function SystemForm({ system, clientId, onClose }: { system?: SystemRow; clientId?: string | null; onClose: () => void }) {
  const { saveSystem, deleteSystem } = useFinanceMutations();
  const { data: clients = [] } = useClients();
  const { toast } = useUI();
  const [name, setName] = useState(system?.name ?? '');
  const [cid, setCid] = useState<string | null>(system?.clientId ?? clientId ?? null);
  const [status, setStatus] = useState<SystemStatus>(system?.status ?? 'active');
  const [monthly, setMonthly] = useState(moneyStr(system?.monthlyValue ?? 0));
  const [setup, setSetup] = useState(moneyStr(system?.setupValue ?? 0));
  const [setupDate, setSetupDate] = useState(system?.setupDate ?? '');
  const [cost, setCost] = useState(moneyStr(system?.monthlyCost ?? 0));
  const [billingStart, setBillingStart] = useState(system?.billingStart ?? '');
  const [billingDay, setBillingDay] = useState(system?.billingDay ? String(system.billingDay) : '');
  const [url, setUrl] = useState(system?.url ?? '');
  const [notes, setNotes] = useState(system?.notes ?? '');
  const [more, setMore] = useState(!!(system?.setupValue || system?.monthlyCost || system?.billingStart || system?.billingDay || system?.url || system?.notes));
  const [error, setError] = useState('');

  async function save() {
    if (!name.trim()) return setError('Dê um nome ao sistema.');
    const day = billingDay ? Number(billingDay) : null;
    if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) return setError('O dia da cobrança deve ficar entre 1 e 31.');
    try {
      await saveSystem.mutateAsync({
        id: system?.id,
        data: {
          name: name.trim(), clientId: cid, status, monthlyValue: parseBRL(monthly), setupValue: parseBRL(setup), setupDate: setupDate || null,
          monthlyCost: parseBRL(cost), billingStart: billingStart || null, billingDay: day, url: url.trim() || null, notes,
        },
      });
      toast(system ? 'Sistema atualizado' : 'Sistema cadastrado');
      onClose();
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Não foi possível salvar.'); }
  }

  return (
    <Modal title={system ? 'Editar sistema' : 'Novo sistema vendido'} onClose={onClose}
      footer={<>
        {system && <button className="btn danger" onClick={async () => { if (confirm(`Apagar “${system.name}”?`)) { await deleteSystem.mutateAsync(system.id); toast('Sistema apagado'); onClose(); } }}>Apagar</button>}
        <button className="btn grow" onClick={onClose}>Cancelar</button>
        <button className="btn primary grow" onClick={save} disabled={saveSystem.isPending}>Salvar</button></>}>
      <form className="sheet-body" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="field"><label htmlFor="sn">Nome do sistema *</label><input id="sn" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!system} placeholder="Ex.: Sistema de pedidos" maxLength={160} /></div>
        <div className="field"><label htmlFor="sm">Valor mensal (R$)</label><input id="sm" className="input" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="100" /></div>
        <div className="field">
          <span className="label">Como está</span>
          <div className="chips">
            {STATUS_ORDER.map((s) => (
              <button type="button" key={s} className={`chip ${status === s ? 'on' : ''}`} style={status === s ? { background: STATUS_META[s].color } : undefined} onClick={() => setStatus(s)} aria-pressed={status === s}>{STATUS_META[s].label}</button>
            ))}
          </div>
          <p className="xs faint">{STATUS_META[status].hint}. Só “No ar” entra no faturamento atual.</p>
        </div>
        <div className="field">
          <label htmlFor="sc">Cliente <span className="faint">(opcional)</span></label>
          <select id="sc" className="select" value={cid ?? ''} onChange={(e) => setCid(e.target.value || null)}>
            <option value="">Sem cliente</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start', paddingLeft: 0 }} onClick={() => setMore((v) => !v)}>{more ? 'Menos detalhes ▴' : 'Mais detalhes (implantação, custo, datas…) ▾'}</button>
        {more && (
          <>
            <div className="grid2">
              <div className="field"><label htmlFor="ss">Implantação (R$)</label><input id="ss" className="input" inputMode="decimal" value={setup} onChange={(e) => setSetup(e.target.value)} placeholder="valor único" /></div>
              <div className="field"><label htmlFor="sd">Recebe em</label><input id="sd" className="input" type="date" value={setupDate} onChange={(e) => setSetupDate(e.target.value)} /></div>
            </div>
            <div className="grid2">
              <div className="field"><label htmlFor="sb">Começa a cobrar</label><input id="sb" className="input" type="date" value={billingStart} onChange={(e) => setBillingStart(e.target.value)} /></div>
              <div className="field"><label htmlFor="sday">Dia da cobrança</label><input id="sday" className="input" inputMode="numeric" value={billingDay} onChange={(e) => setBillingDay(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="1 a 31" /></div>
            </div>
            <div className="field"><label htmlFor="sk">Custo mensal (hospedagem, ferramentas…)</label><input id="sk" className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0" /></div>
            <div className="field"><label htmlFor="su">Link do sistema</label><input id="su" className="input" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></div>
            <div className="field"><label htmlFor="sno">Observações</label><textarea id="sno" className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          </>
        )}
        <p className="small muted">Fatura {fmtBRL(parseBRL(monthly))}/mês{parseBRL(monthly) ? ` · ${fmtBRL(parseBRL(monthly) * 12)}/ano` : ''}.</p>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/* ---------------- Agendar pós-venda ---------------- */
const PRESETS = [
  { days: 3, label: '3 dias', text: 'Primeiro contato pós-venda' },
  { days: 7, label: '7 dias', text: 'Ver como o sistema está funcionando' },
  { days: 15, label: '15 dias', text: 'Tirar dúvidas' },
  { days: 30, label: '30 dias', text: 'Tirar dúvidas e pedir feedback' },
  { days: 90, label: '90 dias', text: 'Revisão e novas necessidades' },
];

export function FollowupSheet({ client, systems, onClose }: { client: Client; systems: SystemRow[]; onClose: () => void }) {
  const { followups } = useFinanceMutations();
  const { toast } = useUI();
  const [picked, setPicked] = useState<number[]>([7, 30]);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [text, setText] = useState('');
  const [systemId, setSystemId] = useState<string>(systems.length === 1 ? systems[0].id : '');
  const [error, setError] = useState('');

  async function save() {
    const items: { days?: number; date?: string; time?: string | null; text?: string }[] = picked.map((d) => ({ days: d, text: PRESETS.find((p) => p.days === d)!.text }));
    if (date) items.push({ date, time: time || null, text: text.trim() || undefined });
    if (!items.length) return setError('Escolha ao menos um prazo ou uma data.');
    try {
      await followups.mutateAsync({ clientId: client.id, items, systemId: systemId || null });
      toast(`${items.length} ${items.length === 1 ? 'pós-venda agendado' : 'pós-vendas agendados'} na agenda`);
      onClose();
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Não foi possível agendar.'); }
  }

  return (
    <Modal title="Agendar pós-venda" onClose={onClose}
      footer={<><button className="btn grow" onClick={onClose}>Cancelar</button><button className="btn primary grow" onClick={save} disabled={followups.isPending}>Agendar</button></>}>
      <div className="sheet-body">
        <p className="small muted">Cria lembretes na sua agenda para <b>{client.name}</b>, com notificação no dia.</p>
        <div className="field">
          <span className="label">Daqui a quanto tempo</span>
          <div className="chips">
            {PRESETS.map((p) => (
              <button key={p.days} type="button" className={`chip ${picked.includes(p.days) ? 'on' : ''}`} aria-pressed={picked.includes(p.days)}
                onClick={() => setPicked(picked.includes(p.days) ? picked.filter((d) => d !== p.days) : [...picked, p.days].sort((a, b) => a - b))}>{p.label}</button>
            ))}
          </div>
          <p className="xs faint">{picked.map((d) => PRESETS.find((p) => p.days === d)!.text).join(' · ') || 'Nenhum prazo escolhido'}</p>
        </div>
        <div className="field">
          <span className="label">Ou numa data específica</span>
          <div className="grid2">
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Data" />
            <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Horário" />
          </div>
          {date && <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="O que fazer? (ex.: ligar para renovar)" maxLength={160} />}
        </div>
        {systems.length > 0 && (
          <div className="field"><label htmlFor="fs">Sobre qual sistema? <span className="faint">(opcional)</span></label>
            <select id="fs" className="select" value={systemId} onChange={(e) => setSystemId(e.target.value)}><option value="">Nenhum em especial</option>{systems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        )}
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
