import { addDays, isoWeekday } from './dates';
import { ICON_BY_KEY, type FlowEdge, type FlowNode, type Repeat } from './flow';

export interface PlanItem {
  nodeId: string;
  order: number;
  title: string;
  date: string;
  time: string | null;
  level: 1 | 2 | 3;
  notes: string;
  checklist: string[];
  repeat: Repeat;
  weekdays: number[];
  recurrence: { freq: 'daily' | 'weekly' | 'monthly'; interval: number; byWeekday?: number[] } | null;
}

/** Ordem de leitura do fluxo: segue as setas (quem não tem seta chegando vem primeiro); ciclos não travam. */
export function flowOrder(nodes: FlowNode[], edges: FlowEdge[]): FlowNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const pos = (a: FlowNode, b: FlowNode) => a.y - b.y || a.x - b.x;
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  const out = new Map<string, string[]>();
  for (const e of edges) {
    if (!byId.has(e.from.node) || !byId.has(e.to.node) || e.from.node === e.to.node) continue;
    indeg.set(e.to.node, (indeg.get(e.to.node) ?? 0) + 1);
    out.set(e.from.node, [...(out.get(e.from.node) ?? []), e.to.node]);
  }
  const done = new Set<string>();
  const result: FlowNode[] = [];
  const ready = nodes.filter((n) => !indeg.get(n.id)).sort(pos);
  const take = (n: FlowNode) => {
    done.add(n.id);
    result.push(n);
    for (const t of out.get(n.id) ?? []) {
      indeg.set(t, (indeg.get(t) ?? 1) - 1);
      const tn = byId.get(t)!;
      if (indeg.get(t) === 0 && !done.has(t) && !ready.includes(tn)) ready.push(tn);
    }
  };
  while (result.length < nodes.length) {
    if (!ready.length) {
      // sobrou um ciclo: começa pelo bloco mais à esquerda/em cima que ainda não entrou
      const rest = nodes.filter((n) => !done.has(n.id)).sort(pos);
      ready.push(rest[0]);
    }
    ready.sort(pos);
    const n = ready.shift()!;
    if (!done.has(n.id)) take(n);
  }
  return result;
}

const isWeekend = (d: string) => isoWeekday(d) >= 6;
const nextBusiness = (d: string) => { let x = d; while (isWeekend(x)) x = addDays(x, 1); return x; };
function addBusiness(d: string, n: number) {
  let x = nextBusiness(d);
  for (let i = 0; i < n; i++) { x = addDays(x, 1); while (isWeekend(x)) x = addDays(x, 1); }
  return x;
}

export const taskEnabled = (n: FlowNode) => n.step?.enabled ?? ICON_BY_KEY.get(n.type)?.task !== false;

/** Monta as tarefas do fluxo a partir de uma data de início. */
export function buildPlan(nodes: FlowNode[], edges: FlowEdge[], start: string, opts: { skipWeekends?: boolean } = {}): PlanItem[] {
  const order = flowOrder(nodes, edges);
  const preds = new Map<string, string[]>();
  for (const e of edges) preds.set(e.to.node, [...(preds.get(e.to.node) ?? []), e.from.node]);
  const offset = new Map<string, number>();
  for (const n of order) {
    const ps = (preds.get(n.id) ?? []).filter((p) => offset.has(p));
    const base = ps.length ? Math.max(...ps.map((p) => offset.get(p)!)) : 0;
    offset.set(n.id, base + (n.step?.days ?? (ps.length ? 1 : 0)));
  }
  const items: PlanItem[] = [];
  for (const n of order) {
    if (!taskEnabled(n)) continue;
    const s = n.step ?? {};
    const repeat: Repeat = s.repeat ?? 'none';
    // rotina (repete) começa na data de início; passo comum segue a cadeia de dias
    const off = repeat === 'none' ? offset.get(n.id) ?? 0 : 0;
    let date = opts.skipWeekends ? addBusiness(start, off) : addDays(start, off);
    let weekdays = s.weekdays?.length ? [...new Set(s.weekdays)].sort() : [];
    let recurrence: PlanItem['recurrence'] = null;
    if (repeat === 'daily') recurrence = { freq: 'daily', interval: 1 };
    else if (repeat === 'weekdays') { weekdays = [1, 2, 3, 4, 5]; recurrence = { freq: 'weekly', interval: 1, byWeekday: weekdays }; }
    else if (repeat === 'weekly') {
      if (!weekdays.length) weekdays = [isoWeekday(date)];
      recurrence = { freq: 'weekly', interval: 1, byWeekday: weekdays };
    } else if (repeat === 'monthly') recurrence = { freq: 'monthly', interval: 1 };
    if (recurrence?.freq === 'weekly') for (let i = 0; i < 7 && !weekdays.includes(isoWeekday(date)); i++) date = addDays(date, 1);
    items.push({
      nodeId: n.id,
      order: items.length + 1,
      title: (s.title?.trim() || n.label.trim() || ICON_BY_KEY.get(n.type)?.label || 'Passo').slice(0, 200),
      date,
      time: s.time || null,
      level: s.level ?? 1,
      notes: s.notes ?? '',
      checklist: (s.list ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 30),
      repeat,
      weekdays,
      recurrence,
    });
  }
  return items;
}

export const REPEAT_LABEL: Record<Repeat, string> = { none: 'Uma vez', daily: 'Todo dia', weekdays: 'Dias úteis', weekly: 'Dias da semana', monthly: 'Todo mês' };
export const WEEKDAY_SHORT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
