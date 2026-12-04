import type { FlowData, FlowEdge, FlowNode, Repeat, Side, Step } from './flow';

/** Atalho para descrever um bloco: tipo, texto e o passo (tarefa) dele. */
interface Item {
  t: string; l: string;
  d?: number; time?: string; lv?: 1 | 2 | 3; list?: string; notes?: string; rep?: Repeat; wd?: number[]; off?: boolean; title?: string;
}

const stepOf = (i: Item): Step | undefined => {
  const s: Step = {};
  if (i.d !== undefined) s.days = i.d;
  if (i.time) s.time = i.time;
  if (i.lv) s.level = i.lv;
  if (i.list) s.list = i.list;
  if (i.notes) s.notes = i.notes;
  if (i.rep) s.repeat = i.rep;
  if (i.wd) s.weekdays = i.wd;
  if (i.title) s.title = i.title;
  if (i.off) s.enabled = false;
  return Object.keys(s).length ? s : undefined;
};

const node = (id: string, i: Item, x: number, y: number): FlowNode => {
  const step = stepOf(i);
  return { id, type: i.t, x, y, label: i.l, ...(step ? { step } : {}) };
};

const edge = (n: number, f: string, fs: Side, t: string, ts: Side, label = ''): FlowEdge => ({ id: `e${n}`, from: { node: f, side: fs }, to: { node: t, side: ts }, label });

/** Fila de passos em "cobrinha": a linha seguinte volta no sentido contrário, então a seta de ligação é curta. */
function linear(items: Item[], per = 5): FlowData {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  items.forEach((it, i) => {
    const row = Math.floor(i / per);
    const col = row % 2 === 0 ? i % per : per - 1 - (i % per);
    nodes.push(node(`n${i}`, it, col * 200, row * 190));
    if (i > 0) {
      const prevRow = Math.floor((i - 1) / per);
      if (prevRow === row) edges.push(edge(i, `n${i - 1}`, row % 2 === 0 ? 'right' : 'left', `n${i}`, row % 2 === 0 ? 'left' : 'right'));
      else edges.push(edge(i, `n${i - 1}`, 'bottom', `n${i}`, 'top'));
    }
  });
  return { nodes, edges, view: { x: 0, y: 0, zoom: 1 } };
}

export interface FlowTemplate { key: string; name: string; description: string; group: string; data: () => FlowData }

const empty = (): FlowData => ({ nodes: [], edges: [], view: { x: 0, y: 0, zoom: 1 } });

/* ---------- Caminho do dinheiro (sem tarefas) ---------- */
function adToProfit(): FlowData {
  const specs: [string, string, number, number, string][] = [
    ['ad', 'ad', 0, 0, 'Anúncio'], ['page', 'sales-page', 200, 0, 'Página de vendas'], ['cli', 'person', 400, 0, 'Cliente'], ['deal', 'deal', 600, 0, 'Fechamento'],
    ['pay', 'payment', 800, 0, 'Pagamento'], ['gain', 'gain', 1000, 0, 'Ganho'], ['exp', 'expense', 1000, 190, 'Despesas'], ['tax', 'tax', 800, 190, 'Impostos'],
    ['profit', 'profit', 600, 190, 'Lucro'], ['inv', 'invest', 400, 190, 'Reinvestir'],
  ];
  const links: [string, Side, string, Side, string?][] = [
    ['ad', 'right', 'page', 'left'], ['page', 'right', 'cli', 'left'], ['cli', 'right', 'deal', 'left'], ['deal', 'right', 'pay', 'left'], ['pay', 'right', 'gain', 'left', 'entra'],
    ['gain', 'bottom', 'exp', 'top', 'sai'], ['exp', 'left', 'tax', 'right'], ['tax', 'left', 'profit', 'right'], ['profit', 'left', 'inv', 'right', 'sobra'], ['inv', 'left', 'ad', 'bottom', 'volta'],
  ];
  return {
    nodes: specs.map(([id, type, x, y, label]) => ({ id, type, x, y, label })),
    edges: links.map(([f, fs, t, ts, l], i) => edge(i, f, fs, t, ts, l ?? '')),
    view: { x: 0, y: 0, zoom: 1 },
  };
}

/* ---------- Do contato ao fechamento, com os dois caminhos ---------- */
function sellSystem(): FlowData {
  const n: [string, Item, number, number][] = [
    ['lead', { t: 'lead', l: 'Novo contato (lead)', d: 0, lv: 2, notes: 'Quem é? De onde veio? O que ele faz?' }, 0, 0],
    ['call', { t: 'call', l: 'Ligar para o cliente', d: 0, lv: 3, time: '10:00', list: 'Se apresentar em 10 segundos\nPerguntar como ele organiza hoje\nOferecer uma conversa rápida' }, 200, 0],
    ['zap', { t: 'whatsapp', l: 'Mandar a apresentação', d: 0, lv: 2, list: 'Enviar vídeo ou PDF curto\nPerguntar o melhor horário' }, 400, 0],
    ['demo', { t: 'video', l: 'Reunião / demonstração', d: 2, lv: 3, list: 'Mostrar o sistema funcionando\nAnotar o que ele pediu' }, 600, 0],
    ['prop', { t: 'contract', l: 'Enviar proposta', d: 1, lv: 3, list: 'Escopo e prazo\nValor da mensalidade e da implantação' }, 800, 0],
    ['dec', { t: 'decision', l: 'Cliente aceitou?' }, 1000, 0],
    ['retry', { t: 'call', l: 'Retomar contato', d: 7, lv: 2, notes: 'Perguntar o que faltou para decidir.' }, 1200, 0],
    ['close', { t: 'deal', l: 'Fechar e assinar', d: 1, lv: 3 }, 1000, 190],
    ['pay', { t: 'payment', l: 'Receber a entrada', d: 1, lv: 3 }, 800, 190],
    ['build', { t: 'product', l: 'Fazer o sistema', d: 7, lv: 2, list: 'Configurar\nCadastrar dados do cliente\nTestar tudo' }, 600, 190],
    ['ship', { t: 'truck', l: 'Entregar ao cliente', d: 2, lv: 3 }, 400, 190],
    ['after', { t: 'support', l: 'Pós-venda', d: 7, lv: 1, list: 'Perguntar se está usando\nTirar dúvidas\nPedir indicação' }, 200, 190],
    ['bill', { t: 'invoice', l: 'Cobrar a mensalidade', d: 23, lv: 2, rep: 'monthly' }, 0, 190],
  ];
  const e: [string, Side, string, Side, string?][] = [
    ['lead', 'right', 'call', 'left'], ['call', 'right', 'zap', 'left'], ['zap', 'right', 'demo', 'left'], ['demo', 'right', 'prop', 'left'], ['prop', 'right', 'dec', 'left'],
    ['dec', 'right', 'retry', 'left', 'Não'], ['dec', 'bottom', 'close', 'top', 'Sim'], ['close', 'left', 'pay', 'right'], ['pay', 'left', 'build', 'right'],
    ['build', 'left', 'ship', 'right'], ['ship', 'left', 'after', 'right'], ['after', 'left', 'bill', 'right'],
  ];
  return { nodes: n.map(([id, it, x, y]) => node(id, it, x, y)), edges: e.map(([f, fs, t, ts, l], i) => edge(i, f, fs, t, ts, l ?? '')), view: { x: 0, y: 0, zoom: 1 } };
}

export const TEMPLATES: FlowTemplate[] = [
  { key: 'blank', name: 'Em branco', group: 'Começar', description: 'Comece do zero e monte do seu jeito.', data: empty },
  {
    key: 'my-routine', name: 'Minha rotina do dia', group: 'Rotina',
    description: 'Horários fixos que se repetem: acordar, treino, trabalho, almoço, estudo e sono. Vira lembretes recorrentes na agenda.',
    data: () => linear([
      { t: 'wake', l: 'Acordar', time: '06:30', rep: 'daily', lv: 1 },
      { t: 'workout', l: 'Treino', time: '07:00', rep: 'weekly', wd: [1, 3, 5], lv: 2 },
      { t: 'plan', l: 'Planejar o dia', time: '08:30', rep: 'weekdays', lv: 2, list: 'Olhar a agenda\nEscolher as 3 prioridades' },
      { t: 'focus', l: 'Trabalho focado', time: '09:00', rep: 'weekdays', lv: 2, notes: 'Sem celular. Uma coisa de cada vez.' },
      { t: 'meal', l: 'Almoço e pausa', time: '12:30', rep: 'daily', lv: 1 },
      { t: 'call', l: 'Ligar e atender clientes', time: '14:00', rep: 'weekdays', lv: 3 },
      { t: 'search', l: 'Prospectar novos clientes', time: '16:00', rep: 'weekly', wd: [2, 4], lv: 2, notes: 'Usar a aba Prospecção.' },
      { t: 'wallet', l: 'Revisar o financeiro', time: '17:30', rep: 'weekly', wd: [5], lv: 2 },
      { t: 'list', l: 'Encerrar o dia', time: '18:30', rep: 'weekdays', lv: 1, list: 'Anotar o que ficou pendente\nPreparar o dia de amanhã' },
      { t: 'study', l: 'Estudar / ler', time: '21:00', rep: 'daily', lv: 1 },
      { t: 'sleep', l: 'Dormir', time: '22:30', rep: 'daily', lv: 1 },
      { t: 'plan', l: 'Revisão da semana', time: '19:00', rep: 'weekly', wd: [7], lv: 2, list: 'O que deu certo?\nO que ajustar?\nMetas da próxima semana' },
    ], 4),
  },
  {
    key: 'week-review', name: 'Organização da semana', group: 'Rotina',
    description: 'Planejar na segunda, acompanhar no meio e fechar a semana na sexta.',
    data: () => linear([
      { t: 'plan', l: 'Planejar a semana', time: '08:00', rep: 'weekly', wd: [1], lv: 3, list: 'Definir metas\nListar clientes para contatar\nBloquear horários' },
      { t: 'call', l: 'Contatos da semana', time: '10:00', rep: 'weekly', wd: [2, 3], lv: 2 },
      { t: 'report', l: 'Conferir o andamento', time: '17:00', rep: 'weekly', wd: [3], lv: 1 },
      { t: 'wallet', l: 'Conferir recebimentos', time: '16:00', rep: 'weekly', wd: [5], lv: 2 },
      { t: 'trophy', l: 'Fechar a semana', time: '18:00', rep: 'weekly', wd: [5], lv: 2, list: 'Comemorar o que deu certo\nAnotar aprendizados' },
    ], 5),
  },
  { key: 'sell-system', name: 'Vender um sistema (do contato ao fechamento)', group: 'Vendas', description: 'Ligar, apresentar, propor, fechar, entregar e cobrar — com os caminhos “aceitou” e “não aceitou”.', data: sellSystem },
  {
    key: 'cold-call', name: 'Prospecção por ligação', group: 'Vendas',
    description: 'Listar clientes em potencial, ligar, mandar WhatsApp para quem não atendeu e marcar reuniões.',
    data: () => linear([
      { t: 'search', l: 'Listar 20 clientes em potencial', d: 0, lv: 2, list: 'Usar a aba Prospecção\nSalvar nome e telefone' },
      { t: 'call', l: 'Ligar para a lista', d: 1, lv: 3, time: '10:00', list: 'Ligar entre 10h e 12h\nAnotar quem atendeu' },
      { t: 'whatsapp', l: 'Mensagem para quem não atendeu', d: 0, lv: 2, time: '14:00' },
      { t: 'wait', l: 'Aguardar respostas', d: 1, off: true },
      { t: 'video', l: 'Marcar reuniões', d: 0, lv: 3 },
      { t: 'write', l: 'Anotar os resultados', d: 0, lv: 1 },
    ]),
  },
  {
    key: 'proposal-follow', name: 'Acompanhar uma proposta', group: 'Vendas',
    description: 'Cadência de contatos depois de enviar a proposta, sem deixar o cliente esquecido.',
    data: () => linear([
      { t: 'contract', l: 'Enviar a proposta', d: 0, lv: 3 },
      { t: 'whatsapp', l: 'Confirmar que chegou', d: 1, lv: 2 },
      { t: 'call', l: 'Ligar para tirar dúvidas', d: 2, lv: 2 },
      { t: 'chat', l: 'Segundo lembrete', d: 3, lv: 2 },
      { t: 'discount', l: 'Oferecer condição especial', d: 3, lv: 2, notes: 'Só se fizer sentido.' },
      { t: 'deal', l: 'Fechar ou encerrar', d: 3, lv: 3 },
    ]),
  },
  {
    key: 'onboarding', name: 'Atender um cliente novo', group: 'Entrega',
    description: 'Do contrato assinado até o sistema no ar, o depoimento e o acompanhamento de 30 dias.',
    data: () => linear([
      { t: 'contract', l: 'Assinar contrato', d: 0, lv: 3 },
      { t: 'payment', l: 'Receber a entrada', d: 1, lv: 3 },
      { t: 'video', l: 'Reunião de briefing', d: 1, lv: 3, list: 'Entender o negócio\nDefinir o que entra primeiro' },
      { t: 'folder', l: 'Juntar acessos e informações', d: 2, lv: 2 },
      { t: 'product', l: 'Fazer o trabalho', d: 7, lv: 2 },
      { t: 'review', l: 'Mostrar e ajustar', d: 2, lv: 2 },
      { t: 'truck', l: 'Entregar', d: 1, lv: 3 },
      { t: 'whatsapp', l: 'Pedir depoimento e indicação', d: 3, lv: 1 },
      { t: 'support', l: 'Acompanhamento de 30 dias', d: 30, lv: 2 },
    ]),
  },
  {
    key: 'after-sale', name: 'Entrega e pós-venda', group: 'Entrega', description: 'Da venda do sistema até a mensalidade e o suporte.',
    data: () => linear([
      { t: 'deal', l: 'Venda fechada', d: 0, lv: 3 }, { t: 'contract', l: 'Contrato', d: 1, lv: 2 }, { t: 'payment', l: 'Entrada', d: 1, lv: 3 },
      { t: 'product', l: 'Desenvolvimento', d: 7, lv: 2 }, { t: 'server', l: 'Sistema no ar', d: 3, lv: 3 }, { t: 'support', l: 'Pós-venda', d: 7, lv: 1 },
      { t: 'whatsapp', l: 'Dúvidas e feedback', d: 7, lv: 1 }, { t: 'money', l: 'Mensalidade' }, { t: 'idea', l: 'Nova venda', d: 14, lv: 1 },
    ]),
  },
  {
    key: 'collections', name: 'Cobrança sem constrangimento', group: 'Dinheiro',
    description: 'Lembrar antes do vencimento, cobrar com educação e combinar uma nova data.',
    data: () => linear([
      { t: 'bell', l: 'Lembrar o vencimento', d: 0, lv: 1 }, { t: 'invoice', l: 'Enviar o boleto / Pix', d: 2, lv: 2 }, { t: 'whatsapp', l: 'Cobrar com educação', d: 2, lv: 2 },
      { t: 'call', l: 'Ligar para combinar', d: 2, lv: 3 }, { t: 'deadline', l: 'Combinar nova data', d: 1, lv: 2 }, { t: 'check', l: 'Dar baixa no pagamento', d: 1, lv: 2 },
    ]),
  },
  { key: 'ad-to-profit', name: 'Do anúncio ao lucro', group: 'Dinheiro', description: 'O caminho do dinheiro: do tráfego ao que sobra, com despesa, imposto e reinvestimento.', data: adToProfit },
  {
    key: 'launch', name: 'Lançar uma oferta', group: 'Marketing',
    description: 'Definir a oferta, criar a página, subir anúncios, divulgar e medir.',
    data: () => linear([
      { t: 'idea', l: 'Definir a oferta', d: 0, lv: 3 }, { t: 'design', l: 'Criar página e artes', d: 3, lv: 2 }, { t: 'write', l: 'Escrever os textos', d: 1, lv: 2 },
      { t: 'ad', l: 'Subir os anúncios', d: 2, lv: 3 }, { t: 'social', l: 'Divulgar nas redes', d: 0, lv: 2 }, { t: 'whatsapp', l: 'Falar com meus contatos', d: 0, lv: 2 },
      { t: 'deal', l: 'Atender interessados', d: 1, lv: 3 }, { t: 'report', l: 'Medir os resultados', d: 7, lv: 2 },
    ]),
  },
  {
    key: 'content-week', name: 'Conteúdo da semana', group: 'Marketing',
    description: 'Do tema ao post publicado, com resposta aos comentários e leitura dos números.',
    data: () => linear([
      { t: 'idea', l: 'Escolher os temas', d: 0, lv: 2 }, { t: 'write', l: 'Escrever o roteiro', d: 1, lv: 2 }, { t: 'camera', l: 'Gravar', d: 1, lv: 2 },
      { t: 'edit', l: 'Editar', d: 1, lv: 2 }, { t: 'social', l: 'Publicar', d: 1, lv: 3 }, { t: 'chat', l: 'Responder comentários', d: 1, lv: 1 }, { t: 'report', l: 'Ver os números', d: 3, lv: 1 },
    ]),
  },
  {
    key: 'project', name: 'Projeto passo a passo', group: 'Gestão',
    description: 'Qualquer trabalho: combinar, planejar, executar, revisar e entregar.',
    data: () => linear([
      { t: 'target', l: 'Definir o objetivo', d: 0, lv: 3 }, { t: 'plan', l: 'Planejar as etapas', d: 1, lv: 2 }, { t: 'setup', l: 'Preparar o que precisa', d: 1, lv: 2 },
      { t: 'focus', l: 'Executar', d: 5, lv: 2 }, { t: 'review', l: 'Revisar', d: 2, lv: 2 }, { t: 'truck', l: 'Entregar', d: 1, lv: 3 }, { t: 'trophy', l: 'Avaliar e comemorar', d: 1, lv: 1 },
    ]),
  },
  {
    key: 'hire', name: 'Contratar alguém', group: 'Gestão',
    description: 'Da vaga à integração: divulgar, triar, entrevistar e escolher.',
    data: () => linear([
      { t: 'write', l: 'Descrever a vaga', d: 0, lv: 2 }, { t: 'social', l: 'Divulgar', d: 1, lv: 2 }, { t: 'search', l: 'Triar os currículos', d: 5, lv: 2 }, { t: 'video', l: 'Entrevistar', d: 3, lv: 3 },
      { t: 'check', l: 'Escolher', d: 2, lv: 3 }, { t: 'contract', l: 'Enviar a proposta', d: 1, lv: 3 }, { t: 'training', l: 'Integração', d: 7, lv: 2 },
    ]),
  },
  {
    key: 'event', name: 'Organizar um evento', group: 'Gestão',
    description: 'Data, local, convidados, divulgação e o dia do evento.',
    data: () => linear([
      { t: 'target', l: 'Definir objetivo e data', d: 0, lv: 3 }, { t: 'visit', l: 'Escolher o local', d: 3, lv: 2 }, { t: 'calc', l: 'Fechar o orçamento', d: 2, lv: 2 }, { t: 'send', l: 'Convidar as pessoas', d: 3, lv: 2 },
      { t: 'social', l: 'Divulgar', d: 3, lv: 2 }, { t: 'list', l: 'Conferir tudo (checklist)', d: 7, lv: 3 }, { t: 'party', l: 'Dia do evento', d: 1, lv: 3 }, { t: 'heart', l: 'Agradecer os convidados', d: 1, lv: 1 },
    ], 4),
  },
];

export const TEMPLATE_GROUPS = [...new Set(TEMPLATES.map((t) => t.group))];
