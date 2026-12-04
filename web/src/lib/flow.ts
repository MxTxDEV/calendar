import {
  Banknote, BarChart3, Bell, Book, BookOpen, Brain, Bug, Calculator, Calendar, Camera, Car, Clipboard, ClipboardCheck, Cloud, Code2, Coffee, Coins,
  CreditCard, Database, DollarSign, Dumbbell, Eye, Filter, Flag, FolderOpen, Gift, GitBranch, Globe, GraduationCap, Handshake, Headphones, Heart,
  Hourglass, House, Inbox, Landmark, Laptop, LayoutTemplate, Lightbulb, Mail, Megaphone, MessageCircle, MessageSquare, Moon, Package, Palette,
  PartyPopper, PenTool, Pencil, Percent, Phone, PhoneCall, Plane, Play, PiggyBank, Presentation, Receipt, Repeat, Rocket, Search, Send, Server,
  Settings, Share2, Shield, ShoppingCart, Smartphone, Sparkles, Star, StickyNote, Stethoscope, Store, Sun, Tag, Target, Timer, TrendingDown,
  TrendingUp, Trophy, Truck, TriangleAlert, Upload, User, UserCheck, UserPlus, UserX, Users, Utensils, Video, Wallet, Wrench, BadgeDollarSign,
  CircleCheck, CircleHelp, MapPin, FileText,
  type LucideIcon,
} from 'lucide-react';

export type Side = 'top' | 'right' | 'bottom' | 'left';
export type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

/** Passo a passo: o bloco vira uma tarefa na agenda. */
export interface Step {
  enabled?: boolean;
  title?: string;
  days?: number; // dias depois da etapa anterior
  time?: string | null;
  level?: 1 | 2 | 3;
  notes?: string;
  list?: string; // um item por linha (vira checklist)
  repeat?: Repeat;
  weekdays?: number[]; // 1 = segunda … 7 = domingo
}

export interface FlowNode { id: string; type: string; x: number; y: number; label: string; color?: string | null; anim?: string | null; glow?: boolean; step?: Step }
export interface FlowEdge { id: string; from: { node: string; side: Side }; to: { node: string; side: Side }; label: string; color?: string | null; animated?: boolean | null }
export interface FlowView { x: number; y: number; zoom: number }
export interface FlowData { nodes: FlowNode[]; edges: FlowEdge[]; view: FlowView; fx?: { edges?: boolean } }

export interface IconDef { key: string; label: string; color: string; icon: LucideIcon; group: string; task?: boolean }

const I = (key: string, label: string, color: string, icon: LucideIcon, group: string, task = true): IconDef => ({ key, label, color, icon, group, task });

/** Catálogo de ícones do quadro (cada um remete a uma coisa diferente). */
export const ICONS: IconDef[] = [
  // fluxo
  I('start', 'Início', '#34c759', Play, 'Fluxo'), I('idea', 'Ideia', '#ff9500', Lightbulb, 'Fluxo'), I('target', 'Meta', '#af52de', Target, 'Fluxo'),
  I('decision', 'Decisão', '#5856d6', GitBranch, 'Fluxo', false), I('question', 'Dúvida', '#8e8e93', CircleHelp, 'Fluxo', false),
  I('check', 'Concluído', '#30d158', CircleCheck, 'Fluxo'), I('wait', 'Aguardar', '#a2845e', Hourglass, 'Fluxo', false), I('repeat', 'Repetir', '#64d2ff', Repeat, 'Fluxo'),
  I('bell', 'Lembrete', '#ff9f0a', Bell, 'Fluxo'), I('alert', 'Atenção', '#ff453a', TriangleAlert, 'Fluxo'), I('star', 'Prioridade', '#ffd60a', Star, 'Fluxo'),
  I('rocket', 'Lançar', '#ff375f', Rocket, 'Fluxo'), I('deadline', 'Prazo', '#8e8e93', Calendar, 'Fluxo'), I('end', 'Fim', '#1c1c1e', Flag, 'Fluxo', false),
  I('note', 'Nota', '#ffcc00', StickyNote, 'Fluxo', false),
  // contato
  I('call', 'Ligar', '#34c759', Phone, 'Contato'), I('callin', 'Atender ligação', '#30b0c7', PhoneCall, 'Contato'), I('whatsapp', 'WhatsApp', '#25d366', MessageCircle, 'Contato'),
  I('email', 'E-mail', '#ff6482', Mail, 'Contato'), I('chat', 'Conversa', '#0a84ff', MessageSquare, 'Contato'), I('video', 'Reunião online', '#5e5ce6', Video, 'Contato'),
  I('demo', 'Apresentação', '#bf5af2', Presentation, 'Contato'), I('visit', 'Visita', '#ff9500', MapPin, 'Contato'), I('send', 'Enviar', '#007aff', Send, 'Contato'),
  I('inbox', 'Caixa de entrada', '#636366', Inbox, 'Contato'), I('social', 'Redes sociais', '#e84393', Share2, 'Contato'),
  // vendas
  I('lead', 'Novo lead', '#32ade6', UserPlus, 'Vendas'), I('person', 'Cliente', '#0a84ff', User, 'Vendas'), I('qualified', 'Cliente qualificado', '#34c759', UserCheck, 'Vendas'),
  I('lost', 'Perdido', '#8e8e93', UserX, 'Vendas', false), I('team', 'Equipe', '#5e5ce6', Users, 'Vendas'), I('search', 'Pesquisar', '#64748b', Search, 'Vendas'),
  I('ad', 'Anúncio / Tráfego', '#ff3b30', Megaphone, 'Vendas'), I('sales-page', 'Página de vendas', '#007aff', LayoutTemplate, 'Vendas'), I('funnel', 'Funil', '#32ade6', Filter, 'Vendas'),
  I('contract', 'Proposta / Contrato', '#64748b', FileText, 'Vendas'), I('deal', 'Fechamento', '#ff9f0a', Handshake, 'Vendas'), I('cart', 'Carrinho', '#ff6b6b', ShoppingCart, 'Vendas', false),
  I('store', 'Loja', '#00b8d4', Store, 'Vendas'), I('gift', 'Oferta / Bônus', '#ff375f', Gift, 'Vendas'), I('price', 'Preço', '#ff9500', Tag, 'Vendas'),
  I('discount', 'Desconto', '#ff453a', Percent, 'Vendas'), I('site', 'Site', '#0a84ff', Globe, 'Vendas'),
  // trabalho e entrega
  I('product', 'Produto / Sistema', '#bf5af2', Package, 'Trabalho'), I('code', 'Programar', '#5856d6', Code2, 'Trabalho'), I('design', 'Design', '#ff6482', Palette, 'Trabalho'),
  I('write', 'Escrever', '#ff9500', Pencil, 'Trabalho'), I('edit', 'Editar', '#af52de', PenTool, 'Trabalho'), I('camera', 'Gravar / Foto', '#ff3b30', Camera, 'Trabalho'),
  I('test', 'Testar', '#ff9f0a', Bug, 'Trabalho'), I('setup', 'Configurar', '#636366', Settings, 'Trabalho'), I('server', 'Hospedagem', '#636366', Server, 'Trabalho'),
  I('db', 'Banco de dados', '#0a84ff', Database, 'Trabalho'), I('cloud', 'Nuvem', '#64d2ff', Cloud, 'Trabalho'), I('mobile', 'Aplicativo', '#32ade6', Smartphone, 'Trabalho'),
  I('laptop', 'Computador', '#8e8e93', Laptop, 'Trabalho'), I('tools', 'Manutenção', '#a2845e', Wrench, 'Trabalho'), I('secure', 'Segurança', '#30d158', Shield, 'Trabalho'),
  I('folder', 'Arquivos', '#ff9f0a', FolderOpen, 'Trabalho'), I('docs', 'Documentação', '#64748b', BookOpen, 'Trabalho'), I('review', 'Revisar', '#5e5ce6', Eye, 'Trabalho'),
  I('upload', 'Publicar', '#007aff', Upload, 'Trabalho'), I('truck', 'Entregar', '#00b8d4', Truck, 'Trabalho'), I('support', 'Suporte / Pós-venda', '#00b8d4', Headphones, 'Trabalho'),
  I('report', 'Relatório', '#30b0c7', BarChart3, 'Trabalho'), I('training', 'Treinamento', '#5856d6', GraduationCap, 'Trabalho'), I('list', 'Checklist', '#34c759', ClipboardCheck, 'Trabalho'),
  // dinheiro
  I('payment', 'Pagamento', '#34c759', CreditCard, 'Dinheiro'), I('money', 'Dinheiro', '#28a745', DollarSign, 'Dinheiro', false), I('gain', 'Ganho', '#34c759', TrendingUp, 'Dinheiro', false),
  I('profit', 'Lucro', '#1f9d55', BadgeDollarSign, 'Dinheiro', false), I('expense', 'Despesa', '#ff3b30', TrendingDown, 'Dinheiro'), I('invest', 'Investimento', '#007aff', PiggyBank, 'Dinheiro'),
  I('tax', 'Impostos / Nota', '#8e6e53', Receipt, 'Dinheiro'), I('invoice', 'Cobrança', '#ff9f0a', Banknote, 'Dinheiro'), I('wallet', 'Carteira', '#a2845e', Wallet, 'Dinheiro'),
  I('bank', 'Banco', '#5e5ce6', Landmark, 'Dinheiro'), I('coins', 'Reserva', '#ffd60a', Coins, 'Dinheiro'), I('calc', 'Calcular', '#636366', Calculator, 'Dinheiro'),
  // rotina e vida
  I('wake', 'Acordar', '#ff9f0a', Sun, 'Rotina'), I('sleep', 'Dormir', '#5e5ce6', Moon, 'Rotina'), I('workout', 'Treino', '#ff453a', Dumbbell, 'Rotina'),
  I('meal', 'Refeição', '#ff9500', Utensils, 'Rotina'), I('coffee', 'Pausa / Café', '#a2845e', Coffee, 'Rotina'), I('study', 'Estudar', '#0a84ff', Book, 'Rotina'),
  I('focus', 'Trabalho focado', '#af52de', Brain, 'Rotina'), I('plan', 'Planejar', '#34c759', Clipboard, 'Rotina'), I('timer', 'Cronômetro', '#ff6482', Timer, 'Rotina'),
  I('home', 'Casa', '#32ade6', House, 'Rotina'), I('health', 'Saúde', '#ff375f', Stethoscope, 'Rotina'), I('heart', 'Família / Pessoal', '#ff2d55', Heart, 'Rotina'),
  I('travel', 'Viagem', '#64d2ff', Plane, 'Rotina'), I('car', 'Deslocamento', '#8e8e93', Car, 'Rotina'), I('party', 'Comemorar', '#ffd60a', PartyPopper, 'Rotina', false),
  I('trophy', 'Meta batida', '#ff9f0a', Trophy, 'Rotina', false), I('care', 'Autocuidado', '#bf5af2', Sparkles, 'Rotina'), I('coffee-break', 'Descanso', '#8e8e93', Coffee, 'Rotina'),
];
export const ICON_BY_KEY = new Map(ICONS.map((i) => [i.key, i]));
export const NODE_COLORS = ['#34c759', '#007aff', '#ff3b30', '#ff9500', '#af52de', '#32ade6', '#ff6482', '#636366'];

/** Movimentos que dá para aplicar a um ícone. */
export const ANIMS: { key: string; label: string }[] = [
  { key: 'none', label: 'Parado' }, { key: 'pulse', label: 'Pulsar' }, { key: 'float', label: 'Flutuar' }, { key: 'bounce', label: 'Quicar' },
  { key: 'wiggle', label: 'Balançar' }, { key: 'spin', label: 'Girar' }, { key: 'ping', label: 'Radar' },
];

/** Próximos passos sugeridos para cada tipo de bloco: [ícone, texto]. */
type Sug = [type: string, label: string][];
const SUGGEST: Record<string, Sug> = {
  start: [['idea', 'Definir o objetivo'], ['plan', 'Planejar'], ['search', 'Pesquisar clientes']],
  idea: [['plan', 'Planejar'], ['write', 'Escrever o plano'], ['target', 'Definir a meta']],
  lead: [['call', 'Ligar para o cliente'], ['whatsapp', 'Mandar mensagem'], ['email', 'Enviar apresentação']],
  person: [['call', 'Ligar para o cliente'], ['demo', 'Apresentar a oferta'], ['contract', 'Enviar proposta']],
  search: [['lead', 'Salvar os contatos'], ['call', 'Ligar para os contatos'], ['whatsapp', 'Mandar mensagem']],
  call: [['whatsapp', 'Enviar WhatsApp'], ['video', 'Agendar reunião'], ['decision', 'Atendeu?']],
  callin: [['write', 'Anotar o pedido'], ['video', 'Marcar reunião']],
  whatsapp: [['wait', 'Aguardar resposta'], ['call', 'Ligar'], ['contract', 'Enviar proposta']],
  email: [['wait', 'Aguardar resposta'], ['call', 'Ligar para confirmar']],
  chat: [['call', 'Ligar'], ['contract', 'Enviar proposta']],
  demo: [['contract', 'Enviar proposta'], ['decision', 'Cliente gostou?']],
  video: [['contract', 'Enviar proposta'], ['write', 'Anotar combinados']],
  visit: [['contract', 'Enviar proposta'], ['write', 'Anotar combinados']],
  contract: [['deal', 'Negociar e fechar'], ['wait', 'Aguardar retorno'], ['call', 'Ligar para acompanhar']],
  deal: [['payment', 'Receber a entrada'], ['product', 'Fazer o sistema'], ['contract', 'Assinar contrato']],
  decision: [['check', 'Sim — seguir'], ['repeat', 'Não — tentar de novo'], ['lost', 'Encerrar']],
  wait: [['call', 'Ligar para cobrar resposta'], ['decision', 'Respondeu?']],
  payment: [['product', 'Começar a entrega'], ['gain', 'Entrou dinheiro']],
  product: [['test', 'Testar'], ['review', 'Revisar com o cliente'], ['truck', 'Entregar']],
  code: [['test', 'Testar'], ['review', 'Revisar']],
  design: [['review', 'Aprovar com o cliente'], ['upload', 'Publicar']],
  write: [['review', 'Revisar'], ['social', 'Publicar']],
  camera: [['edit', 'Editar'], ['social', 'Postar']],
  edit: [['review', 'Revisar'], ['social', 'Postar']],
  test: [['review', 'Mostrar ao cliente'], ['truck', 'Entregar']],
  review: [['truck', 'Entregar'], ['upload', 'Publicar']],
  truck: [['support', 'Pós-venda'], ['invoice', 'Cobrar a mensalidade'], ['whatsapp', 'Pedir feedback']],
  support: [['whatsapp', 'Pedir feedback'], ['idea', 'Oferecer nova venda']],
  invoice: [['wait', 'Aguardar pagamento'], ['call', 'Ligar para cobrar']],
  ad: [['sales-page', 'Página de vendas'], ['lead', 'Captar contatos']],
  'sales-page': [['person', 'Cliente'], ['payment', 'Pagamento']],
  gain: [['expense', 'Despesas'], ['tax', 'Impostos'], ['invest', 'Reinvestir']],
  expense: [['tax', 'Impostos'], ['profit', 'Lucro']],
  wake: [['workout', 'Treino'], ['meal', 'Café da manhã'], ['plan', 'Planejar o dia']],
  workout: [['meal', 'Café da manhã'], ['plan', 'Planejar o dia']],
  meal: [['focus', 'Trabalho focado'], ['plan', 'Planejar']],
  plan: [['focus', 'Trabalho focado'], ['call', 'Ligar para clientes'], ['list', 'Checklist do dia']],
  focus: [['coffee', 'Pausa'], ['meal', 'Almoço']],
  study: [['write', 'Fazer anotações'], ['sleep', 'Dormir']],
  sleep: [['wake', 'Acordar']],
};
const FALLBACK_SUG: Sug = [['check', 'Concluir'], ['wait', 'Aguardar'], ['decision', 'Decisão']];
export const suggestionsFor = (type: string): Sug => SUGGEST[type] ?? FALLBACK_SUG;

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

