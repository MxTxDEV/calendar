import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BellRing, ChevronRight, Plus, Search } from 'lucide-react';
import { CategoryEditor } from './Settings';
import { ReminderRow } from '../components/ReminderRow';
import { CategoryIcon } from '../lib/category-icons';
import { greeting } from '../lib/dates';
import { useCategoryMap, usePushState, useToggleDone } from '../lib/hooks';
import { useCategories, useMe, useReminders } from '../lib/queries';
import { SMART, type SmartId } from '../lib/smart';
import { useUI } from '../lib/ui';

const ORDER: SmartId[] = ['hoje', 'agendados', 'todos', 'urgentes'];

export function HomePage() {
  const { data, isLoading } = useReminders();
  const { data: categories = [] } = useCategories();
  const { data: me } = useMe();
  const nav = useNavigate();
  const cats = useCategoryMap();
  const toggle = useToggleDone();
  const { openView } = useUI();
  const push = usePushState();
  const [q, setQ] = useState('');
  const [newList, setNewList] = useState(false);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term || !data) return null;
    return [...data.open, ...data.completed].filter((o) => `${o.title} ${o.description} ${o.notes}`.toLowerCase().includes(term));
  }, [q, data]);

  if (isLoading || !data) return <div className="col" style={{ gap: 12 }}><div className="skeleton" style={{ height: 40, width: 200 }} /><div className="skeleton" style={{ height: 240 }} /></div>;

  const countFor = (id: string) => data.open.filter((o) => o.categoryId === id).length;
  const hour = Number(new Date().toLocaleString('en-GB', { timeZone: data.timezone, hour: '2-digit', hour12: false }));

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{greeting(hour)}{me ? `, ${me.name.split(' ')[0]}` : ''}</div>
          <h1>Lembretes</h1>
        </div>
      </div>

      {(push === 'off' || push === 'ios-install') && (
        <Link to="/notificacoes" className="banner" style={{ marginBottom: 14, color: 'inherit' }}>
          <BellRing size={22} color="var(--accent)" />
          <div className="grow"><b>Ative as notificações</b><div className="small muted">{push === 'ios-install' ? 'Instale o app na Tela de Início para receber avisos no iPhone.' : 'Receba o resumo do dia e os avisos mesmo com o app fechado.'}</div></div>
          <span className="btn sm primary">Ativar</span>
        </Link>
      )}

      <div className="search">
        <Search size={17} />
        <input className="input" type="search" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar lembretes" />
      </div>

      {results ? (
        <div className="group">
          {results.length === 0 ? <div className="empty small">Nada encontrado.</div> : results.map((t, i) => (
            <ReminderRow key={t.id} index={i} task={t} today={data.today} showDate showList category={t.categoryId ? cats.get(t.categoryId) : undefined} onOpen={() => openView(t)} onToggle={() => toggle(t)} />
          ))}
        </div>
      ) : (
        <>
          <div className="tiles">
            {ORDER.map((id) => {
              const m = SMART[id];
              const Icon = m.icon;
              return (
                <button key={id} className="tile" onClick={() => nav(`/lista/${id}`)}>
                  <div className="top">
                    <span className="ico" style={{ background: m.color }}>{Icon ? <Icon size={19} /> : <b style={{ letterSpacing: '-0.08em', fontSize: 15 }}>!!!</b>}</span>
                    <span className="n nums">{data.counts[m.countKey]}</span>
                  </div>
                  <span className="lbl">{m.title}</span>
                </button>
              );
            })}
            <button className="tile wide" onClick={() => nav('/lista/concluidos')}>
              <span className="ico" style={{ background: SMART.concluidos.color }}>{(() => { const I = SMART.concluidos.icon!; return <I size={19} />; })()}</span>
              <span className="lbl">Concluídos</span>
              <span className="n nums">{data.counts.completed}</span>
            </button>
          </div>

          <div className="section-head" style={{ marginTop: 26 }}><h2>Minhas listas</h2></div>
          <div className="group">
            {categories.map((c) => (
              <button key={c.id} className="list-row" onClick={() => nav(`/lista/${c.id}`)}>
                <span className="ico" style={{ background: c.color }}><CategoryIcon name={c.icon} size={17} /></span>
                <span className="name">{c.name}</span>
                <span className="count nums">{countFor(c.id)}</span>
                <ChevronRight size={18} color="var(--text-3)" />
              </button>
            ))}
            <button className="list-row" onClick={() => setNewList(true)}>
              <span className="ico" style={{ background: 'var(--fill)', color: 'var(--accent)' }}><Plus size={18} /></span>
              <span className="name" style={{ color: 'var(--accent)' }}>Adicionar lista</span>
            </button>
          </div>
        </>
      )}
      {newList && <CategoryEditor category={null} onClose={() => setNewList(false)} />}
    </>
  );
}
