import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity, CalendarPlus, Check, Link2, ListOrdered, Maximize, Maximize2, Minimize2, Plus, Redo2, Repeat, Search, Square, Trash2, Undo2, Unlink, ZoomIn, ZoomOut,
  Play as PlayIcon, LayoutTemplate as TemplateIcon,
} from 'lucide-react';
import {
  ICON_BY_KEY, ICONS, NODE_H, NODE_W, SIDES, autoLink, edgeGeometry, fitView, nearestPort, nodeCenter, portPos, uid,
  type FlowData, type FlowEdge, type FlowNode, type FlowView, type Pt, type Side, type Step,
} from '../lib/flow';
import { api } from '../lib/api';
import { todayIn } from '../lib/dates';
import { flowOrder, taskEnabled } from '../lib/flowPlan';
import { useSettings } from '../lib/queries';
import { FlowInspector } from './FlowInspector';
import { ScheduleDialog, TemplatesDialog } from './FlowDialogs';

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;
const GRID = 8;
const MAGNET_PX = 44; // alcance do ímã, em pixels de tela
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const snap = (v: number) => Math.round(v / GRID) * GRID;
// posição relativa de cada porta dentro do bloco
const REL: Record<Side, Pt> = { top: { x: 56, y: 0 }, right: { x: 88, y: 32 }, bottom: { x: 56, y: 64 }, left: { x: 24, y: 32 } };

type Sel = { kind: 'node' | 'edge'; id: string } | null;
interface Snapshot { nodes: FlowNode[]; edges: FlowEdge[] }
type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'node'; id: string; sx: number; sy: number; nx: number; ny: number; moved: boolean; before: Snapshot }
  | { kind: 'connect'; node: string; side: Side }
  | { kind: 'palette'; type: string; sx: number; sy: number; moved: boolean }
  | null;

interface Progress { nodeId: string; taskId: string; date: string; status: string; recurring: boolean }

export function FlowCanvas({ initial, onChange, flowId }: { initial: FlowData; onChange: (d: FlowData) => void; flowId: string }) {
  const [data, setData] = useState<Snapshot>({ nodes: initial.nodes, edges: initial.edges });
  const [view, setView] = useState<FlowView>(initial.view);
  const [sel, setSel] = useState<Sel>(null);
  const [editing, setEditing] = useState<Sel>(null);
  const [magnet, setMagnet] = useState(true);
  const [full, setFull] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [preview, setPreview] = useState<{ from: { node: string; side: Side }; to: Pt; snap: { node: string; side: Side } | null } | null>(null);
  const [ghost, setGhost] = useState<{ type: string; x: number; y: number } | null>(null);
  const [, setTick] = useState(0);
  const [fxEdges, setFxEdges] = useState(initial.fx?.edges ?? true);
  const [nums, setNums] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [templates, setTemplates] = useState(false);
  const [sim, setSim] = useState<{ order: string[]; i: number } | null>(null);
  const { data: settings } = useSettings();
  const today = todayIn(settings?.timezone ?? 'America/Sao_Paulo');
  const progressQ = useQuery({
    queryKey: ['workflow-progress', flowId],
    queryFn: () => api<{ items: Progress[] }>(`/workflows/${flowId}/progress`).then((r) => r.items),
    refetchOnWindowFocus: true, refetchInterval: 60_000,
  });

  const boardRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ ...data, view, magnet });
  stateRef.current = { ...data, view, magnet };
  const dragRef = useRef<Drag>(null);
  const undoRef = useRef<Snapshot[]>([]);
  const redoRef = useRef<Snapshot[]>([]);
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d0: number; z0: number } | null>(null);
  const lastType = useRef('mouse');
  const mounted = useRef(false);

  /* ---------- helpers ---------- */
  const toWorld = useCallback((cx: number, cy: number): Pt => {
    const r = boardRef.current!.getBoundingClientRect();
    const v = stateRef.current.view;
    return { x: (cx - r.left - v.x) / v.zoom, y: (cy - r.top - v.y) / v.zoom };
  }, []);

  const apply = useCallback((next: Partial<Snapshot>, record = true) => {
    const cur = stateRef.current;
    if (record) {
      undoRef.current.push({ nodes: cur.nodes, edges: cur.edges });
      if (undoRef.current.length > 80) undoRef.current.shift();
      redoRef.current = [];
    }
    const merged = { nodes: next.nodes ?? cur.nodes, edges: next.edges ?? cur.edges };
    stateRef.current = { ...cur, ...merged };
    setData(merged);
  }, []);

  const undo = useCallback(() => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    const cur = stateRef.current;
    redoRef.current.push({ nodes: cur.nodes, edges: cur.edges });
    stateRef.current = { ...cur, ...prev };
    setData(prev);
    setSel(null);
  }, []);
  const redo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return;
    const cur = stateRef.current;
    undoRef.current.push({ nodes: cur.nodes, edges: cur.edges });
    stateRef.current = { ...cur, ...next };
    setData(next);
    setSel(null);
  }, []);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const el = boardRef.current!;
    const r = el.getBoundingClientRect();
    const px = (cx ?? r.left + r.width / 2) - r.left;
    const py = (cy ?? r.top + r.height / 2) - r.top;
    setView((v) => {
      const zoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const k = zoom / v.zoom;
      return { zoom, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  }, []);

  const fit = useCallback(() => {
    const r = boardRef.current?.getBoundingClientRect();
    if (r) setView(fitView(stateRef.current.nodes, r.width, r.height));
  }, []);

  const addNode = useCallback((type: string, center: Pt) => {
    const def = ICON_BY_KEY.get(type);
    if (!def) return;
    const { nodes, edges, magnet: mg } = stateRef.current;
    const fresh: FlowNode = { id: uid(), type, x: snap(center.x - NODE_W / 2), y: snap(center.y - 32), label: def.label };
    const link = mg ? autoLink(nodes, fresh) : null;
    apply({ nodes: [...nodes, fresh], edges: link ? [...edges, link] : edges });
    setSel({ kind: 'node', id: fresh.id });
  }, [apply]);

  const viewportCenter = useCallback((): Pt => {
    const r = boardRef.current!.getBoundingClientRect();
    return toWorld(r.left + r.width / 2 + (Math.random() - 0.5) * 80, r.top + r.height / 2 + (Math.random() - 0.5) * 80);
  }, [toWorld]);

  const deleteSelection = useCallback(() => {
    const s = sel;
    if (!s) return;
    const { nodes, edges } = stateRef.current;
    if (s.kind === 'node') apply({ nodes: nodes.filter((n) => n.id !== s.id), edges: edges.filter((e) => e.from.node !== s.id && e.to.node !== s.id) });
    else apply({ edges: edges.filter((e) => e.id !== s.id) });
    setSel(null);
    setEditing(null);
  }, [sel, apply]);

  const duplicateSelection = useCallback(() => {
    if (sel?.kind !== 'node') return;
    const n = stateRef.current.nodes.find((x) => x.id === sel.id);
    if (!n) return;
    const copy = { ...n, id: uid(), x: n.x + 32, y: n.y + 32 };
    apply({ nodes: [...stateRef.current.nodes, copy] });
    setSel({ kind: 'node', id: copy.id });
  }, [sel, apply]);

  /* ---------- eventos globais (mover, soltar, teclado) ---------- */
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // pinça (dois dedos)
      if (pointers.current.size === 2 && pinch.current) {
        const [a, b] = [...pointers.current.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const target = clamp(pinch.current.z0 * (d / pinch.current.d0), MIN_ZOOM, MAX_ZOOM);
        zoomAt(target / stateRef.current.view.zoom, (a.x + b.x) / 2, (a.y + b.y) / 2);
        return;
      }
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === 'pan') {
        setView((v) => ({ ...v, x: d.vx + (e.clientX - d.sx), y: d.vy + (e.clientY - d.sy) }));
      } else if (d.kind === 'node') {
        const z = stateRef.current.view.zoom;
        const dx = (e.clientX - d.sx) / z, dy = (e.clientY - d.sy) / z;
        if (!d.moved && Math.hypot(dx, dy) * z < 3) return;
        d.moved = true;
        const nx = snap(d.nx + dx), ny = snap(d.ny + dy);
        const nodes = stateRef.current.nodes.map((n) => (n.id === d.id ? { ...n, x: nx, y: ny } : n));
        stateRef.current = { ...stateRef.current, nodes };
        setData({ nodes, edges: stateRef.current.edges });
      } else if (d.kind === 'connect') {
        const p = toWorld(e.clientX, e.clientY);
        const range = MAGNET_PX / stateRef.current.view.zoom;
        const near = nearestPort(stateRef.current.nodes, p, range, d.node);
        setPreview({ from: { node: d.node, side: d.side }, to: p, snap: near });
      } else if (d.kind === 'palette') {
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) d.moved = true;
        if (d.moved) setGhost({ type: d.type, x: e.clientX, y: e.clientY });
      }
    };
    const onUp = (e: PointerEvent) => {
      pointers.current.delete(e.pointerId);
      if (pointers.current.size < 2) pinch.current = null;
      const d = dragRef.current;
      dragRef.current = null;
      if (!d) return;
      if (d.kind === 'node' && d.moved) {
        undoRef.current.push(d.before);
        if (undoRef.current.length > 80) undoRef.current.shift();
        redoRef.current = [];
      } else if (d.kind === 'connect') {
        const p = toWorld(e.clientX, e.clientY);
        const near = nearestPort(stateRef.current.nodes, p, MAGNET_PX / stateRef.current.view.zoom, d.node);
        setPreview(null);
        if (near) {
          const { edges } = stateRef.current;
          const exists = edges.some((x) => x.from.node === d.node && x.to.node === near.node);
          if (!exists) {
            const edge: FlowEdge = { id: uid(), from: { node: d.node, side: d.side }, to: { node: near.node, side: near.side }, label: '' };
            apply({ edges: [...edges, edge] });
            setSel({ kind: 'edge', id: edge.id });
          }
        }
      } else if (d.kind === 'palette') {
        setGhost(null);
        const r = boardRef.current?.getBoundingClientRect();
        const over = r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!d.moved) addNode(d.type, viewportCenter());
        else if (over) addNode(d.type, toWorld(e.clientX, e.clientY));
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { if (sel) { e.preventDefault(); deleteSelection(); } }
      else if (e.key === 'Escape') { setSel(null); setFull(false); }
      else if (e.key === 'Enter' && sel?.kind === 'node') { e.preventDefault(); setEditing(sel); }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
    };
  }, [addNode, apply, deleteSelection, redo, undo, sel, toWorld, viewportCenter, zoomAt]);

  // zoom com a roda do mouse / pinça do trackpad
  useEffect(() => {
    const el = boardRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // enquadra o conteúdo na primeira abertura de um modelo
  useEffect(() => {
    const v = initial.view;
    if (initial.nodes.length && v.x === 0 && v.y === 0 && v.zoom === 1) requestAnimationFrame(fit);
    else if (!initial.nodes.length) {
      const r = boardRef.current?.getBoundingClientRect();
      if (r) setView({ x: r.width / 2 - 56, y: r.height / 2 - 100, zoom: 1 });
    }
    const onResize = () => setTick((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // avisa o pai (que salva com atraso) a cada mudança
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    onChange({ nodes: data.nodes, edges: data.edges, view, fx: { edges: fxEdges } });
  }, [data, view, fxEdges]); // eslint-disable-line react-hooks/exhaustive-deps

  // simulação: acende os blocos na ordem do fluxo
  useEffect(() => {
    if (!sim) return;
    if (sim.i >= sim.order.length) { const t = setTimeout(() => setSim(null), 900); return () => clearTimeout(t); }
    const t = setTimeout(() => setSim((s) => (s ? { ...s, i: s.i + 1 } : s)), 1000);
    return () => clearTimeout(t);
  }, [sim]);

  /* ---------- interações no quadro ---------- */
  const onBoardDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: stateRef.current.view.zoom };
      dragRef.current = null;
      return;
    }
    setSel(null);
    setEditing(null);
    const v = stateRef.current.view;
    dragRef.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y };
  };

  const onNodeDown = (e: React.PointerEvent, n: FlowNode) => {
    e.stopPropagation();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const port = (e.target as HTMLElement).closest('[data-port]') as HTMLElement | null;
    setSel({ kind: 'node', id: n.id });
    if (port) {
      dragRef.current = { kind: 'connect', node: n.id, side: port.dataset.port as Side };
      setPreview({ from: { node: n.id, side: port.dataset.port as Side }, to: portPos(n, port.dataset.port as Side), snap: null });
      return;
    }
    if (editing?.id === n.id) return;
    dragRef.current = { kind: 'node', id: n.id, sx: e.clientX, sy: e.clientY, nx: n.x, ny: n.y, moved: false, before: { nodes: stateRef.current.nodes, edges: stateRef.current.edges } };
  };

  const setNode = (id: string, patch: Partial<FlowNode>) => apply({ nodes: stateRef.current.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
  const setEdge = (id: string, patch: Partial<FlowEdge>) => apply({ edges: stateRef.current.edges.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const setStep = (id: string, patch: Partial<Step>) =>
    apply({ nodes: stateRef.current.nodes.map((n) => (n.id === id ? { ...n, step: { ...n.step, ...patch } } : n)) });

  /** Cria o próximo bloco ao lado do selecionado, já ligado por uma seta. */
  const addNext = (from: FlowNode, type: string, label: string) => {
    const { nodes, edges } = stateRef.current;
    let y = from.y;
    const x = from.x + 200;
    while (nodes.some((n) => Math.abs(n.x - x) < 80 && Math.abs(n.y - y) < 90)) y += 160;
    const fresh: FlowNode = { id: uid(), type, x, y, label };
    const edge: FlowEdge = { id: uid(), from: { node: from.id, side: 'right' }, to: { node: fresh.id, side: 'left' }, label: '' };
    apply({ nodes: [...nodes, fresh], edges: [...edges, edge] });
    setSel({ kind: 'node', id: fresh.id });
  };

  const applyTemplate = (tpl: FlowData, mode: 'replace' | 'add') => {
    const cur = stateRef.current;
    if (mode === 'replace' || !cur.nodes.length) {
      apply({ nodes: tpl.nodes, edges: tpl.edges });
    } else {
      const map = new Map(tpl.nodes.map((n) => [n.id, uid()]));
      const baseY = Math.max(...cur.nodes.map((n) => n.y)) + 260;
      const minX = Math.min(...cur.nodes.map((n) => n.x));
      apply({
        nodes: [...cur.nodes, ...tpl.nodes.map((n) => ({ ...n, id: map.get(n.id)!, x: n.x + minX, y: n.y + baseY }))],
        edges: [...cur.edges, ...tpl.edges.map((e) => ({ ...e, id: uid(), from: { ...e.from, node: map.get(e.from.node)! }, to: { ...e.to, node: map.get(e.to.node)! } }))],
      });
    }
    setSel(null);
    setTemplates(false);
    requestAnimationFrame(() => requestAnimationFrame(fit));
  };

  const startSim = () => {
    if (sim) { setSim(null); return; }
    const order = flowOrder(stateRef.current.nodes, stateRef.current.edges).map((n) => n.id);
    if (order.length) { setSel(null); setSim({ order, i: 0 }); }
  };

  const numbers = useMemo(() => {
    const m = new Map<string, number>();
    let k = 0;
    for (const n of flowOrder(data.nodes, data.edges)) if (taskEnabled(n)) m.set(n.id, ++k);
    return m;
  }, [data.nodes, data.edges]);

  const progress = useMemo(() => {
    const m = new Map<string, Progress>();
    for (const p of progressQ.data ?? []) {
      const prev = m.get(p.nodeId);
      if (!prev || p.date >= prev.date) m.set(p.nodeId, p);
    }
    return m;
  }, [progressQ.data]);

  const nodeById = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data.nodes]);
  const selNode = sel?.kind === 'node' ? nodeById.get(sel.id) : undefined;
  const selEdge = sel?.kind === 'edge' ? data.edges.find((x) => x.id === sel.id) : undefined;
  const litId = sim && sim.i < sim.order.length ? sim.order[sim.i] : null;
  const visited = new Set(sim ? sim.order.slice(0, sim.i) : []);
  const connecting = preview !== null;

  const edgeViews = data.edges.map((e) => {
    const a = nodeById.get(e.from.node), b = nodeById.get(e.to.node);
    if (!a || !b) return null;
    return { e, ...edgeGeometry(portPos(a, e.from.side), e.from.side, portPos(b, e.to.side), e.to.side) };
  });

  const previewGeo = (() => {
    if (!preview) return null;
    const a = nodeById.get(preview.from.node);
    if (!a) return null;
    const target = preview.snap ? nodeById.get(preview.snap.node) : null;
    const end = target && preview.snap ? portPos(target, preview.snap.side) : preview.to;
    return edgeGeometry(portPos(a, preview.from.side), preview.from.side, end, preview.snap?.side ?? null);
  })();

  const pct = Math.round(view.zoom * 100);
  const [iconQ, setIconQ] = useState('');
  const groups = useMemo(() => {
    const q = iconQ.trim().toLowerCase();
    const list = ICONS.filter((i) => !q || i.label.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
    return [...new Set(list.map((i) => i.group))].map((g) => ({ g, items: list.filter((i) => i.group === g) }));
  }, [iconQ]);

  return (
    <div className={`flow-wrap ${full ? 'full' : ''}`}>
      <aside className={`flow-palette ${paletteOpen ? 'open' : ''}`} aria-label="Ícones">
        <div className="fp-head"><b>Ícones</b><span className="xs muted">arraste para o quadro</span>
          <div className="fi-search"><Search size={14} /><input placeholder="Buscar ícone" value={iconQ} onChange={(e) => setIconQ(e.target.value)} aria-label="Buscar ícone" /></div></div>
        <div className="fp-scroll">
          {groups.map(({ g, items }) => (
            <div key={g}>
              <div className="fp-group">{g}</div>
              <div className="fp-grid">
                {items.map((i) => (
                  <button key={i.key} className="fp-item" title={i.label}
                    onPointerDown={(e) => { lastType.current = e.pointerType; if (e.pointerType === 'mouse' || e.pointerType === 'pen') { e.preventDefault(); dragRef.current = { kind: 'palette', type: i.key, sx: e.clientX, sy: e.clientY, moved: false }; } }}
                    onClick={() => { if (lastType.current === 'touch') { addNode(i.key, viewportCenter()); setPaletteOpen(false); } }}>
                    <span className="fp-ico" style={{ background: i.color }}><i.icon size={20} color="#fff" /></span>
                    <span className="fp-lbl">{i.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </aside>

      <div className="flow-main">
        <div className="flow-toolbar">
          <button className="ft-btn mobile-only" onClick={() => setPaletteOpen((v) => !v)} aria-label="Ícones"><Plus size={18} /> Ícones</button>
          <button className="ft-btn" onClick={undo} disabled={!undoRef.current.length} aria-label="Desfazer"><Undo2 size={18} /></button>
          <button className="ft-btn" onClick={redo} disabled={!redoRef.current.length} aria-label="Refazer"><Redo2 size={18} /></button>
          <span className="ft-sep" />
          <button className="ft-btn" onClick={() => zoomAt(1 / 1.2)} aria-label="Diminuir"><ZoomOut size={18} /></button>
          <button className="ft-btn ft-pct nums" onClick={() => setView((v) => ({ ...v, zoom: 1 }))} title="Voltar para 100%">{pct}%</button>
          <button className="ft-btn" onClick={() => zoomAt(1.2)} aria-label="Aumentar"><ZoomIn size={18} /></button>
          <button className="ft-btn" onClick={fit} aria-label="Enquadrar tudo" title="Enquadrar tudo"><Maximize size={18} /></button>
          <span className="ft-sep" />
          <button className={`ft-btn ${magnet ? 'on' : ''}`} onClick={() => setMagnet((v) => !v)} aria-pressed={magnet} title="Imã: ao soltar um ícone perto de outro, a seta liga sozinha">
            {magnet ? <Link2 size={18} /> : <Unlink size={18} />}<span className="desk-only"> Imã</span>
          </button>
          <button className={`ft-btn ${fxEdges ? 'on' : ''}`} onClick={() => setFxEdges((v) => !v)} aria-pressed={fxEdges} title="Setas com movimento"><Activity size={18} /><span className="desk-only"> Movimento</span></button>
          <button className={`ft-btn ${nums ? 'on' : ''}`} onClick={() => setNums((v) => !v)} aria-pressed={nums} title="Mostrar a ordem das etapas"><ListOrdered size={18} /><span className="desk-only"> Etapas</span></button>
          <button className={`ft-btn ${sim ? 'on' : ''}`} onClick={startSim} disabled={!data.nodes.length} title="Percorre o fluxo acendendo cada passo">{sim ? <Square size={16} /> : <PlayIcon size={16} />}<span className="desk-only"> {sim ? 'Parar' : 'Simular'}</span></button>
          <span className="ft-sep" />
          <button className="ft-btn" onClick={() => setTemplates(true)} title="Modelos e sugestões de fluxo"><TemplateIcon size={18} /><span className="desk-only"> Modelos</span></button>
          <span className="spacer" />
          {sel && <button className="ft-btn danger" onClick={deleteSelection} aria-label="Apagar selecionado"><Trash2 size={18} /><span className="desk-only"> Apagar</span></button>}
          <button className="ft-btn cta" onClick={() => setScheduling(true)} disabled={!data.nodes.length} title="Transforma o passo a passo em tarefas na agenda"><CalendarPlus size={18} /> Agendar<span className="desk-only"> passos</span></button>
          <button className="ft-btn" onClick={() => setFull((v) => !v)} aria-label={full ? 'Sair da tela cheia' : 'Tela cheia'} title="Tela cheia">{full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</button>
        </div>

        <div
          ref={boardRef}
          className={`fboard ${connecting ? 'connecting' : ''}`}
          style={{ backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
          onPointerDown={onBoardDown}
        >
          <div className="flayer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
            <svg className="fedges" width="1" height="1">
              <defs>
                <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#8e8e93" /></marker>
                <marker id="arr-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#007aff" /></marker>
              </defs>
              {edgeViews.map((v) => {
                if (!v) return null;
                const selected = sel?.kind === 'edge' && sel.id === v.e.id;
                const moving = v.e.animated ?? fxEdges;
                const lit = !!sim && visited.has(v.e.from.node) && (visited.has(v.e.to.node) || litId === v.e.to.node);
                const col = v.e.color || null;
                return (
                  <g key={v.e.id}>
                    <path d={v.path} className="fe-hit" onPointerDown={(ev) => { ev.stopPropagation(); setSel({ kind: 'edge', id: v.e.id }); }} onDoubleClick={() => setEditing({ kind: 'edge', id: v.e.id })} />
                    <path d={v.path} className={`fe ${selected ? 'sel' : ''} ${lit ? 'lit' : ''}`} style={col && !selected && !lit ? { stroke: col } : undefined} markerEnd={`url(#${selected || lit ? 'arr-sel' : 'arr'})`} />
                    {moving && <circle className="fe-dot" r={4.5} fill={lit ? '#007aff' : col || '#8e8e93'}><animateMotion dur="2.6s" repeatCount="indefinite" path={v.path} /></circle>}
                    {v.e.label && editing?.id !== v.e.id && (
                      <g transform={`translate(${v.mid.x} ${v.mid.y})`} onDoubleClick={() => setEditing({ kind: 'edge', id: v.e.id })}>
                        <rect x={-(v.e.label.length * 3.6 + 8)} y={-11} width={v.e.label.length * 7.2 + 16} height={22} rx={11} className="fe-label-bg" />
                        <text textAnchor="middle" dominantBaseline="central" className="fe-label">{v.e.label}</text>
                      </g>
                    )}
                  </g>
                );
              })}
              {previewGeo && <path d={previewGeo.path} className="fe preview" markerEnd="url(#arr-sel)" />}
            </svg>

            {data.nodes.map((n) => {
              const def = ICON_BY_KEY.get(n.type);
              const Icon = def?.icon ?? Plus;
              const selected = sel?.kind === 'node' && sel.id === n.id;
              const isEditing = editing?.kind === 'node' && editing.id === n.id;
              const color = n.color ?? def?.color ?? '#8e8e93';
              const pr = progress.get(n.id);
              const late = pr && pr.status !== 'done' && !pr.recurring && pr.date < today;
              const cls = ['fnode', selected ? 'sel' : '', n.anim ? `anim-${n.anim}` : '', n.glow ? 'glow' : '', litId === n.id ? 'lit' : '', visited.has(n.id) ? 'seen' : ''].filter(Boolean).join(' ');
              return (
                <div key={n.id} className={cls} style={{ left: n.x, top: n.y, width: NODE_W, minHeight: NODE_H, ['--nc' as string]: color }} onPointerDown={(e) => onNodeDown(e, n)} onDoubleClick={() => setEditing({ kind: 'node', id: n.id })}>
                  <div className="fn-icon" style={{ background: color }}>
                    <Icon size={30} color="#fff" />
                    {nums && numbers.has(n.id) && <span className="fn-num">{numbers.get(n.id)}</span>}
                    {pr && (
                      <span className={`fn-badge ${pr.status === 'done' ? 'done' : late ? 'late' : 'open'}`} title={pr.status === 'done' ? 'Tarefa concluída' : late ? 'Tarefa atrasada' : 'Tarefa agendada'}>
                        {pr.status === 'done' ? <Check size={12} strokeWidth={3.5} /> : pr.recurring ? <Repeat size={11} strokeWidth={3} /> : `${pr.date.slice(8)}/${pr.date.slice(5, 7)}`}
                      </span>
                    )}
                  </div>
                  {isEditing ? (
                    <input className="fn-input" autoFocus defaultValue={n.label} maxLength={80}
                      onPointerDown={(e) => e.stopPropagation()}
                      onBlur={(e) => { setNode(n.id, { label: e.currentTarget.value }); setEditing(null); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(null); e.stopPropagation(); }} />
                  ) : (
                    <div className="fn-label">{n.label}</div>
                  )}
                  {SIDES.map((s) => (
                    <span key={s} data-port={s} className={`fn-port ${preview?.snap?.node === n.id && preview.snap.side === s ? 'snap' : ''}`} style={{ left: REL[s].x - 8, top: REL[s].y - 8 }} />
                  ))}
                </div>
              );
            })}

            {/* edição do texto da seta */}
            {editing?.kind === 'edge' && (() => {
              const v = edgeViews.find((x) => x?.e.id === editing.id);
              if (!v) return null;
              return (
                <input className="fe-input" autoFocus defaultValue={v.e.label} maxLength={40} placeholder="texto da seta" style={{ left: v.mid.x - 60, top: v.mid.y - 16 }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onBlur={(e) => { setEdge(v.e.id, { label: e.currentTarget.value }); setEditing(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditing(null); e.stopPropagation(); }} />
              );
            })()}

          </div>

          {!data.nodes.length && (
            <div className="fboard-hint">
              <b>Seu quadro está vazio</b>
              <p>Arraste um ícone da barra para cá (ou toque em “Ícones”). Puxe a bolinha de um ícone até outro para ligar com uma seta.</p>
            </div>
          )}
          <div className="fboard-help">Roda do mouse: zoom · Arraste o fundo: mover · Duplo clique: editar texto</div>
        </div>
      </div>

      {(selNode || selEdge) && (
        <FlowInspector
          node={selNode} edge={selEdge} fxEdges={fxEdges}
          onNode={(patch) => selNode && setNode(selNode.id, patch)}
          onStep={(patch) => selNode && setStep(selNode.id, patch)}
          onEdge={(patch) => selEdge && setEdge(selEdge.id, patch)}
          onDelete={deleteSelection}
          onDuplicate={duplicateSelection}
          onAddNext={(t, l) => selNode && addNext(selNode, t, l)}
          onClose={() => setSel(null)}
        />
      )}
      {scheduling && <ScheduleDialog flowId={flowId} nodes={data.nodes} edges={data.edges} linkedCount={(progressQ.data ?? []).filter((p) => p.status !== 'done').length} onClose={() => { setScheduling(false); void progressQ.refetch(); }} />}
      {templates && <TemplatesDialog hasContent={data.nodes.length > 0} onPick={applyTemplate} onClose={() => setTemplates(false)} />}

      {ghost && (() => { const d = ICON_BY_KEY.get(ghost.type)!; return <div className="fp-ghost" style={{ left: ghost.x, top: ghost.y, background: d.color }}><d.icon size={26} color="#fff" /></div>; })()}
    </div>
  );
}

void nodeCenter;
