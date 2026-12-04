import {
  BadgeDollarSign, BarChart3, Calendar, CreditCard, DollarSign, FileText, Filter, Flag, GitBranch, Handshake, Headphones, LayoutTemplate,
  Lightbulb, Mail, Megaphone, MessageCircle, Package, PiggyBank, Play, Receipt, Server, StickyNote, Target, TrendingDown, TrendingUp, User, Users,
  type LucideIcon,
} from 'lucide-react';

export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface FlowNode { id: string; type: string; x: number; y: number; label: string; color?: string | null }
export interface FlowEdge { id: string; from: { node: string; side: Side }; to: { node: string; side: Side }; label: string }
export interface FlowView { x: number; y: number; zoom: number }
export interface FlowData { nodes: FlowNode[]; edges: FlowEdge[]; view: FlowView }

export interface IconDef { key: string; label: string; color: string; icon: LucideIcon; group: string }

/** Catálogo de ícones do quadro (cada um remete a uma coisa diferente). */
export const ICONS: IconDef[] = [
  // começo e fim
  { key: 'start', label: 'Início', color: '#34c759', icon: Play, group: 'Fluxo' },
  { key: 'idea', label: 'Ideia', color: '#ff9500', icon: Lightbulb, group: 'Fluxo' },
  { key: 'target', label: 'Meta', color: '#af52de', icon: Target, group: 'Fluxo' },
  { key: 'decision', label: 'Decisão', color: '#5856d6', icon: GitBranch, group: 'Fluxo' },
  { key: 'deadline', label: 'Prazo', color: '#8e8e93', icon: Calendar, group: 'Fluxo' },
  { key: 'end', label: 'Fim', color: '#1c1c1e', icon: Flag, group: 'Fluxo' },
  { key: 'note', label: 'Nota', color: '#ffcc00', icon: StickyNote, group: 'Fluxo' },
  // vendas
  { key: 'ad', label: 'Anúncio / Tráfego', color: '#ff3b30', icon: Megaphone, group: 'Vendas' },
  { key: 'sales-page', label: 'Página de vendas', color: '#007aff', icon: LayoutTemplate, group: 'Vendas' },
  { key: 'funnel', label: 'Funil', color: '#32ade6', icon: Filter, group: 'Vendas' },
  { key: 'person', label: 'Cliente', color: '#0a84ff', icon: User, group: 'Vendas' },
  { key: 'team', label: 'Equipe', color: '#5e5ce6', icon: Users, group: 'Vendas' },
  { key: 'email', label: 'E-mail', color: '#ff6482', icon: Mail, group: 'Vendas' },
  { key: 'whatsapp', label: 'WhatsApp', color: '#25d366', icon: MessageCircle, group: 'Vendas' },
  { key: 'contract', label: 'Proposta / Contrato', color: '#64748b', icon: FileText, group: 'Vendas' },
  { key: 'deal', label: 'Fechamento', color: '#ff9f0a', icon: Handshake, group: 'Vendas' },
  // produto e entrega
  { key: 'product', label: 'Produto / Sistema', color: '#bf5af2', icon: Package, group: 'Entrega' },
  { key: 'server', label: 'Hospedagem', color: '#636366', icon: Server, group: 'Entrega' },
  { key: 'support', label: 'Suporte / Pós-venda', color: '#00b8d4', icon: Headphones, group: 'Entrega' },
  { key: 'report', label: 'Relatório', color: '#30b0c7', icon: BarChart3, group: 'Entrega' },
  // dinheiro
  { key: 'payment', label: 'Pagamento', color: '#34c759', icon: CreditCard, group: 'Dinheiro' },
  { key: 'money', label: 'Dinheiro', color: '#28a745', icon: DollarSign, group: 'Dinheiro' },
  { key: 'gain', label: 'Ganho', color: '#34c759', icon: TrendingUp, group: 'Dinheiro' },
  { key: 'profit', label: 'Lucro', color: '#1f9d55', icon: BadgeDollarSign, group: 'Dinheiro' },
  { key: 'expense', label: 'Despesa', color: '#ff3b30', icon: TrendingDown, group: 'Dinheiro' },
  { key: 'invest', label: 'Investimento', color: '#007aff', icon: PiggyBank, group: 'Dinheiro' },
  { key: 'tax', label: 'Impostos / Nota', color: '#8e6e53', icon: Receipt, group: 'Dinheiro' },
];
export const ICON_BY_KEY = new Map(ICONS.map((i) => [i.key, i]));
export const NODE_COLORS = ['#34c759', '#007aff', '#ff3b30', '#ff9500', '#af52de', '#32ade6', '#ff6482', '#636366'];

/* ---------------- Geometria ---------------- */
export const NODE_W = 112;
export const NODE_H = 104;
const PORT: Record<Side, { x: number; y: number }> = { top: { x: 56, y: 0 }, right: { x: 88, y: 32 }, bottom: { x: 56, y: 64 }, left: { x: 24, y: 32 } };
const NORMAL: Record<Side, { x: number; y: number }> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
export const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

export interface Pt { x: number; y: number }
export const portPos = (n: FlowNode, side: Side): Pt => ({ x: n.x + PORT[side].x, y: n.y + PORT[side].y });
export const nodeCenter = (n: FlowNode): Pt => ({ x: n.x + NODE_W / 2, y: n.y + 32 });

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function edgeGeometry(a: Pt, sa: Side, b: Pt, sb: Side | null) {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const d = clamp(dist / 2, 36, 150);
  const na = NORMAL[sa];
  const nb = sb ? NORMAL[sb] : { x: 0, y: 0 };
  const c1 = { x: a.x + na.x * d, y: a.y + na.y * d };
  const c2 = sb ? { x: b.x + nb.x * d, y: b.y + nb.y * d } : { x: b.x, y: b.y };
  const path = `M ${a.x} ${a.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`;
  // ponto médio da curva (t = 0,5), para o texto da seta
  const mid = { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 };
  return { path, mid };
}

/** Ímã: porta mais próxima do ponto, dentro do alcance (em unidades do quadro). */
export function nearestPort(nodes: FlowNode[], p: Pt, range: number, ignore?: string): { node: string; side: Side } | null {
  let best: { node: string; side: Side; d: number } | null = null;
  for (const n of nodes) {
    if (n.id === ignore) continue;
    const inside = p.x >= n.x && p.x <= n.x + NODE_W && p.y >= n.y && p.y <= n.y + NODE_H;
    for (const s of SIDES) {
      const q = portPos(n, s);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      // soltar em cima do bloco também conecta, na porta mais próxima
      if ((d <= range || inside) && (!best || d < best.d)) best = { node: n.id, side: s, d };
    }
  }
  return best ? { node: best.node, side: best.side } : null;
}

/** Ao soltar um bloco novo perto de outro, escolhe o melhor par de portas para a seta automática. */
export function autoLink(nodes: FlowNode[], fresh: FlowNode, maxDist = 280): FlowEdge | null {
  const c = nodeCenter(fresh);
  let near: FlowNode | null = null;
  let dBest = Infinity;
  for (const n of nodes) {
    const d = Math.hypot(nodeCenter(n).x - c.x, nodeCenter(n).y - c.y);
    if (d < dBest) { dBest = d; near = n; }
  }
  if (!near || dBest > maxDist) return null;
  const nc = nodeCenter(near);
  const dx = c.x - nc.x, dy = c.y - nc.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const from: Side = horizontal ? (dx >= 0 ? 'right' : 'left') : dy >= 0 ? 'bottom' : 'top';
  const to: Side = horizontal ? (dx >= 0 ? 'left' : 'right') : dy >= 0 ? 'top' : 'bottom';
  return { id: uid(), from: { node: near.id, side: from }, to: { node: fresh.id, side: to }, label: '' };
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);

export function fitView(nodes: FlowNode[], w: number, h: number): FlowView {
  if (!nodes.length || !w || !h) return { x: w / 2 - 0, y: h / 2, zoom: 1 };
  const xs = nodes.flatMap((n) => [n.x, n.x + NODE_W]);
  const ys = nodes.flatMap((n) => [n.y, n.y + NODE_H]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 60;
  const zoom = clamp(Math.min((w - pad * 2) / (maxX - minX), (h - pad * 2) / (maxY - minY)), 0.2, 1.2);
  return { zoom, x: (w - (maxX - minX) * zoom) / 2 - minX * zoom, y: (h - (maxY - minY) * zoom) / 2 - minY * zoom };
}

/* ---------------- Modelos prontos ---------------- */
type Spec = [id: string, type: string, x: number, y: number, label: string];
type Link = [from: string, fromSide: Side, to: string, toSide: Side, label?: string];

function build(specs: Spec[], links: Link[]): FlowData {
  return {
    nodes: specs.map(([id, type, x, y, label]) => ({ id, type, x, y, label })),
    edges: links.map(([f, fs, t, ts, label], i) => ({ id: `e${i}`, from: { node: f, side: fs }, to: { node: t, side: ts }, label: label ?? '' })),
    view: { x: 0, y: 0, zoom: 1 },
  };
}

export const TEMPLATES: { key: string; name: string; description: string; data: () => FlowData }[] = [
  {
    key: 'blank', name: 'Em branco', description: 'Comece do zero.', data: () => ({ nodes: [], edges: [], view: { x: 0, y: 0, zoom: 1 } }),
  },
  {
    key: 'ad-to-profit', name: 'Do anúncio ao lucro', description: 'Do tráfego até o dinheiro que sobra, com despesa, imposto e reinvestimento.',
    data: () => build(
      [
        ['ad', 'ad', 0, 0, 'Anúncio'], ['page', 'sales-page', 200, 0, 'Página de vendas'], ['cli', 'person', 400, 0, 'Cliente'],
        ['deal', 'deal', 600, 0, 'Fechamento'], ['pay', 'payment', 800, 0, 'Pagamento'], ['gain', 'gain', 1000, 0, 'Ganho'],
        ['exp', 'expense', 1000, 190, 'Despesas'], ['tax', 'tax', 800, 190, 'Impostos'], ['profit', 'profit', 600, 190, 'Lucro'],
        ['inv', 'invest', 400, 190, 'Reinvestir'],
      ],
      [
        ['ad', 'right', 'page', 'left'], ['page', 'right', 'cli', 'left'], ['cli', 'right', 'deal', 'left'], ['deal', 'right', 'pay', 'left'],
        ['pay', 'right', 'gain', 'left', 'entra'], ['gain', 'bottom', 'exp', 'top', 'sai'], ['exp', 'left', 'tax', 'right'],
        ['tax', 'left', 'profit', 'right'], ['profit', 'left', 'inv', 'right', 'sobra'], ['inv', 'left', 'ad', 'bottom', 'volta'],
      ],
    ),
  },
  {
    key: 'after-sale', name: 'Entrega e pós-venda', description: 'Da venda do sistema até a mensalidade e o suporte.',
    data: () => build(
      [
        ['deal', 'deal', 0, 0, 'Venda fechada'], ['contract', 'contract', 200, 0, 'Contrato'], ['pay', 'payment', 400, 0, 'Entrada'],
        ['build', 'product', 600, 0, 'Desenvolvimento'], ['live', 'server', 800, 0, 'Sistema no ar'], ['sup', 'support', 800, 190, 'Pós-venda'],
        ['mail', 'whatsapp', 600, 190, 'Dúvidas e feedback'], ['mrr', 'money', 400, 190, 'Mensalidade'], ['up', 'idea', 200, 190, 'Nova venda'],
      ],
      [
        ['deal', 'right', 'contract', 'left'], ['contract', 'right', 'pay', 'left'], ['pay', 'right', 'build', 'left'], ['build', 'right', 'live', 'left'],
        ['live', 'bottom', 'sup', 'top'], ['sup', 'left', 'mail', 'right'], ['mail', 'left', 'mrr', 'right'], ['mrr', 'left', 'up', 'right', 'recorrente'],
        ['up', 'top', 'deal', 'bottom'],
      ],
    ),
  },
];
