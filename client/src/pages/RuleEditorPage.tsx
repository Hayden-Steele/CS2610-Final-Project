import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type FinalConnectionState,
  type IsValidConnection,
  type Node,
  type OnConnectStart,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, useParams } from 'react-router';
import { USER_RULES, type RuleScope } from './RulesPage';
import { api, ApiError, errorMessage } from '../api/client';
import type { NodeTypeDef, Rule, RuleGraph, RuleTestResponse, Tag } from '../api/types';
import ItemThumb from '../components/ItemThumb';
import NumberInput from '../components/NumberInput';
import { useHelp } from '../components/Help';
import { Alert, Help, Spinner } from '../components/ui';
import ConnectionLine from '../rules/ConnectionLine';
import { EditorContext } from '../rules/EditorContext';
import NodeSearch, { matchesQuery } from '../rules/NodeSearch';
import NoteNode, { NOTE_SIZE } from '../rules/NoteNode';
import RuleNode from '../rules/RuleNode';
import { copyText, parsePaste } from '../rules/clipboard';
import {
  CATEGORIES,
  CATEGORY_STYLES,
  SOCKET_COLORS,
  SOCKET_LABELS,
  inHandle,
  inputType,
  outHandle,
  outputType,
  parseHandle,
  socketsCompatible,
} from '../rules/sockets';

interface EditorData {
  defs: NodeTypeDef[];
  rule: Rule;
  tags: Tag[];
  scope: RuleScope;
}

/** Default rules are copied to new accounts, which have no tags: leave out nodes that must name a tag. */
const needsTag = (d: NodeTypeDef) => d.fields.some((f) => f.kind === 'tag' && !f.socket);

export default function RuleEditorPage({ scope = USER_RULES }: { scope?: RuleScope }) {
  const { id } = useParams();
  const [data, setData] = useState<EditorData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<{ nodeTypes: NodeTypeDef[] }>('/rules/node-types'),
      api<{ rule: Rule }>(`${scope.api}/${id}`),
      scope.isDefaults ? { tags: [] } : api<{ tags: Tag[] }>('/tags'),
    ])
      .then(([t, r, tg]) =>
        setData({ defs: scope.isDefaults ? t.nodeTypes.filter((d) => !needsTag(d)) : t.nodeTypes, rule: r.rule, tags: tg.tags, scope }),
      )
      .catch((err) => setError(errorMessage(err)));
  }, [id, scope]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner className="mt-16" />;
  return (
    <ReactFlowProvider>
      <Editor key={data.rule.id} {...data} />
    </ReactFlowProvider>
  );
}

// ---------- graph <-> React Flow conversion ----------

const edgeStyle = (color: string) => ({ stroke: color, strokeWidth: 2.5 });

function makeEdge(defMap: Map<string, NodeTypeDef>, sourceType: string | undefined, e: { source: string; sourceHandle: string; target: string; targetHandle: string }): Edge {
  const color = SOCKET_COLORS[outputType(defMap, sourceType, parseHandle(e.sourceHandle)?.id) ?? 'any'];
  return { ...e, id: `e_${e.source}.${e.sourceHandle}_${e.target}.${e.targetHandle}`, style: edgeStyle(color) };
}

/** Notes keep their size in their data, and sit behind the other nodes. */
function noteLayout(type: string, data: Record<string, unknown>): Partial<Node> {
  if (type !== 'note') return {};
  const size = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  return { width: size(data.width, NOTE_SIZE.width), height: size(data.height, NOTE_SIZE.height), zIndex: -1 };
}

function toFlow(graph: RuleGraph, defMap: Map<string, NodeTypeDef>): { nodes: Node[]; edges: Edge[] } {
  const types = new Map(graph.nodes.map((n) => [n.id, n.type]));
  return {
    nodes: graph.nodes.map((n) => ({ id: n.id, type: n.type, position: n.position, data: { ...n.data }, ...noteLayout(n.type, n.data) })),
    edges: graph.edges.map((e) =>
      makeEdge(defMap, types.get(e.source), {
        source: e.source,
        sourceHandle: outHandle(e.sourceHandle),
        target: e.target,
        targetHandle: inHandle(e.targetHandle),
      }),
    ),
  };
}

function fromFlow(nodes: Node[], edges: Edge[]): RuleGraph {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.type ?? '',
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
      data: n.data,
    })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      sourceHandle: parseHandle(e.sourceHandle)?.id ?? '',
      target: e.target,
      targetHandle: parseHandle(e.targetHandle)?.id ?? '',
    })),
  };
}

/** Orders a connection as output -> input, whichever end the drag started from. */
function normalize(c: Connection) {
  const a = parseHandle(c.sourceHandle);
  const b = parseHandle(c.targetHandle);
  if (a?.dir === 'out' && b?.dir === 'in') return { source: c.source, sourceHandle: c.sourceHandle!, target: c.target, targetHandle: c.targetHandle! };
  if (a?.dir === 'in' && b?.dir === 'out') return { source: c.target, sourceHandle: c.targetHandle!, target: c.source, targetHandle: c.sourceHandle! };
  return null;
}

const newId = (type: string) => `${type}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

interface SearchState {
  /** Position in the canvas wrapper, and on screen. */
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  /** Set when the search was opened by dropping a wire on empty canvas. */
  link?: { nodeId: string; handleId: string; dir: 'in' | 'out' };
}

// ---------- editor ----------

function Editor({ defs, rule: initial, tags, scope }: EditorData) {
  const defMap = useMemo(() => new Map(defs.map((d) => [d.type, d])), [defs]);
  const nodeTypes = useMemo(() => Object.fromEntries(defs.map((d) => [d.type, d.type === 'note' ? NoteNode : RuleNode])), [defs]);
  const start = useMemo(() => toFlow(initial.graph, defMap), [initial, defMap]);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(start.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(start.edges);
  const [name, setName] = useState(initial.name);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [description, setDescription] = useState(initial.description);
  const [showDescription, setShowDescription] = useState(initial.description !== '');
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify({ name: initial.name, enabled: initial.enabled, description: initial.description, graph: fromFlow(start.nodes, start.edges) }),
  );
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ kind: 'error' | 'success'; message: string; details?: string[] } | null>(null);
  const [showTest, setShowTest] = useState(false);
  const [testHits, setTestHits] = useState(new Map<string, string>());
  const [search, setSearch] = useState<SearchState | null>(null);
  const [detachFrom, setDetachFrom] = useState<{ nodeId: string; handleId: string } | null>(null);
  const detachRef = useRef<Edge | null>(null);
  const mouse = useRef({ x: 0, y: 0, inside: false });
  const wrapper = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition, fitView } = useReactFlow();

  const graph = useMemo(() => fromFlow(nodes, edges), [nodes, edges]);
  const dirty = JSON.stringify({ name, enabled, description, graph }) !== savedSnapshot;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const connectedInputs = useMemo(() => new Set(edges.map((e) => `${e.target}:${parseHandle(e.targetHandle)?.id}`)), [edges]);
  const ctx = useMemo(
    () => ({ defs: defMap, connectedInputs, testHits, tags, detachFrom }),
    [defMap, connectedInputs, testHits, tags, detachFrom],
  );
  const nodeType = useCallback((nodeId: string) => nodes.find((n) => n.id === nodeId)?.type, [nodes]);

  /** True if wiring source -> target would create a loop. */
  const wouldLoop = useCallback(
    (source: string, target: string) => {
      const stack = [target];
      const seen = new Set<string>();
      while (stack.length) {
        const id = stack.pop()!;
        if (id === source) return true;
        if (seen.has(id)) continue;
        seen.add(id);
        for (const e of edges) if (e.source === id) stack.push(e.target);
      }
      return false;
    },
    [edges],
  );

  const canWire = useCallback(
    (c: { source: string; sourceHandle: string; target: string; targetHandle: string }) => {
      const from = outputType(defMap, nodeType(c.source), parseHandle(c.sourceHandle)?.id);
      const to = inputType(defMap, nodeType(c.target), parseHandle(c.targetHandle)?.id);
      return !!from && !!to && socketsCompatible(from, to) && !wouldLoop(c.source, c.target);
    },
    [defMap, nodeType, wouldLoop],
  );

  /** Adds a wire; an input takes one wire, so this replaces any existing one. */
  const wire = useCallback(
    (c: { source: string; sourceHandle: string; target: string; targetHandle: string }, sourceType = nodeType(c.source)) => {
      setEdges((eds) => [...eds.filter((e) => !(e.target === c.target && e.targetHandle === c.targetHandle)), makeEdge(defMap, sourceType, c)]);
    },
    [defMap, nodeType, setEdges],
  );

  // Dragging from an input that already has a wire picks that wire up (Blender style):
  // the wire stays on its output and can be dropped on another input, or on empty space to remove it.
  const onConnectStart: OnConnectStart = useCallback(
    (_e, { nodeId, handleId, handleType }) => {
      setSearch(null);
      if (handleType !== 'target') return;
      const existing = edges.find((e) => e.target === nodeId && e.targetHandle === handleId);
      if (!existing) return;
      detachRef.current = existing;
      setDetachFrom({ nodeId: existing.source, handleId: existing.sourceHandle ?? '' });
      setEdges((eds) => eds.filter((e) => e.id !== existing.id));
    },
    [edges, setEdges],
  );

  const isValidConnection: IsValidConnection = useCallback(
    (c) => {
      const detached = detachRef.current;
      if (detached) {
        // The drag started at the input, so React Flow reports the hovered socket as the "source".
        if (parseHandle(c.sourceHandle)?.dir !== 'in') return false;
        return canWire({ source: detached.source, sourceHandle: detached.sourceHandle ?? '', target: c.source, targetHandle: c.sourceHandle ?? '' });
      }
      const n = normalize(c as Connection);
      return !!n && canWire(n);
    },
    [canWire],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      const detached = detachRef.current;
      if (detached) {
        wire({ source: detached.source, sourceHandle: detached.sourceHandle ?? '', target: c.source, targetHandle: c.sourceHandle ?? '' });
        return;
      }
      const n = normalize(c);
      if (n) wire(n);
    },
    [wire],
  );

  const openSearch = useCallback((clientX: number, clientY: number, link?: SearchState['link']) => {
    const rect = wrapper.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.min(Math.max(clientX - rect.left, 8), rect.width - 248);
    const y = Math.min(Math.max(clientY - rect.top, 8), rect.height - 320);
    setSearch({ x, y, clientX, clientY, link });
  }, []);

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      const wasDetaching = !!detachRef.current;
      detachRef.current = null;
      setDetachFrom(null);
      if (wasDetaching || state.isValid || state.toHandle || !state.fromHandle?.id) return;
      // Wire dropped on empty canvas: search for a node to connect it to.
      const point = 'changedTouches' in event ? event.changedTouches[0]! : event;
      const handle = parseHandle(state.fromHandle.id);
      if (handle) openSearch(point.clientX, point.clientY, { nodeId: state.fromHandle.nodeId, handleId: state.fromHandle.id, dir: handle.dir });
    },
    [openSearch],
  );

  const searchDefs = useMemo(() => {
    const link = search?.link;
    if (!link) return defs;
    const socketId = parseHandle(link.handleId)?.id;
    if (link.dir === 'out') {
      const t = outputType(defMap, nodeType(link.nodeId), socketId);
      return defs.filter((d) => t && d.inputs.some((s) => socketsCompatible(t, s.type)));
    }
    const t = inputType(defMap, nodeType(link.nodeId), socketId);
    return defs.filter((d) => t && d.outputs.some((s) => socketsCompatible(s.type, t)));
  }, [search, defs, defMap, nodeType]);

  const addNode = useCallback(
    (def: NodeTypeDef, position: { x: number; y: number }) => {
      const id = newId(def.type);
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { id, type: def.type, position, data: {}, selected: true, ...noteLayout(def.type, {}) }]);
      return id;
    },
    [setNodes],
  );

  const pickFromSearch = (def: NodeTypeDef) => {
    if (!search) return;
    const at = screenToFlowPosition({ x: search.clientX, y: search.clientY });
    const link = search.link;
    if (!link) {
      addNode(def, { x: at.x - 96, y: at.y - 12 });
    } else if (link.dir === 'out') {
      const t = outputType(defMap, nodeType(link.nodeId), parseHandle(link.handleId)?.id)!;
      const id = addNode(def, { x: at.x + 10, y: at.y - 40 });
      const input = def.inputs.find((s) => socketsCompatible(t, s.type));
      if (input) wire({ source: link.nodeId, sourceHandle: link.handleId, target: id, targetHandle: inHandle(input.id) });
    } else {
      const t = inputType(defMap, nodeType(link.nodeId), parseHandle(link.handleId)?.id)!;
      const id = addNode(def, { x: at.x - 202, y: at.y - 40 });
      const output = def.outputs.find((s) => socketsCompatible(s.type, t));
      if (output) wire({ source: id, sourceHandle: outHandle(output.id), target: link.nodeId, targetHandle: link.handleId }, def.type);
    }
    setSearch(null);
  };

  const addFromPalette = (def: NodeTypeDef) => {
    const rect = wrapper.current?.getBoundingClientRect();
    const pos = screenToFlowPosition({
      x: (rect?.left ?? 0) + (rect?.width ?? 600) / 2 - 96 + Math.random() * 40,
      y: (rect?.top ?? 0) + (rect?.height ?? 400) / 2 - 60 + Math.random() * 40,
    });
    addNode(def, pos);
  };

  const duplicateSelection = useCallback(() => {
    const selected = nodes.filter((n) => n.selected);
    if (selected.length === 0) return;
    const ids = new Map(selected.map((n) => [n.id, newId(n.type ?? 'node')]));
    const copies = selected.map((n) => ({
      ...n,
      id: ids.get(n.id)!,
      position: { x: n.position.x + 40, y: n.position.y + 40 },
      data: structuredClone(n.data),
      selected: true,
    }));
    const edgeCopies = edges
      .filter((e) => ids.has(e.source) && ids.has(e.target))
      .map((e) => makeEdge(defMap, nodeType(e.source), { source: ids.get(e.source)!, sourceHandle: e.sourceHandle ?? '', target: ids.get(e.target)!, targetHandle: e.targetHandle ?? '' }));
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), ...copies]);
    setEdges((es) => [...es, ...edgeCopies]);
  }, [nodes, edges, defMap, nodeType, setNodes, setEdges]);

  // Copy / paste through the system clipboard (as JSON text), so nodes can move between
  // rules, accounts and servers. Copying with nothing selected copies the whole rule.
  useEffect(() => {
    const inTextField = () => {
      const el = document.activeElement as HTMLElement | null;
      return !!el && (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) || el.isContentEditable);
    };
    const onCopy = (e: ClipboardEvent) => {
      if (search || inTextField() || window.getSelection()?.toString()) return;
      const selected = nodes.filter((n) => n.selected);
      const chosen = selected.length ? selected : nodes;
      if (chosen.length === 0 || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', copyText(fromFlow(chosen, edges), defMap, tags, selected.length ? undefined : description));
      const n = chosen.length;
      setStatus({ kind: 'success', message: `Copied ${selected.length ? '' : 'the whole rule: '}${n} node${n === 1 ? '' : 's'}.` });
    };
    const onPaste = (e: ClipboardEvent) => {
      if (search || inTextField()) return;
      const pasted = parsePaste(e.clipboardData?.getData('text/plain') ?? '', defMap, tags, newId);
      if (!pasted) return;
      e.preventDefault();
      const { graph: g, skippedTypes, missingTags } = pasted;
      const details = [
        ...(skippedTypes.length ? [`Left out nodes this editor doesn't offer: ${skippedTypes.join(', ')}.`] : []),
        ...(missingTags.length ? [`No tag here named ${missingTags.map((t) => `"${t}"`).join(', ')}; choose a tag on those nodes.`] : []),
      ];
      if (g.nodes.length === 0) {
        setStatus({ kind: 'error', message: 'Nothing to paste.', details });
        return;
      }
      // Place the pasted nodes' top-left corner at the mouse (or the middle of the canvas).
      const rect = wrapper.current?.getBoundingClientRect();
      const { x, y, inside } = mouse.current;
      const at = screenToFlowPosition(
        inside || !rect ? { x, y } : { x: rect.left + rect.width / 2 - 100, y: rect.top + rect.height / 2 - 60 },
      );
      const minX = Math.min(...g.nodes.map((n) => n.position.x));
      const minY = Math.min(...g.nodes.map((n) => n.position.y));
      const flow = toFlow(
        { ...g, nodes: g.nodes.map((n) => ({ ...n, position: { x: n.position.x - minX + at.x, y: n.position.y - minY + at.y } })) },
        defMap,
      );
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), ...flow.nodes.map((n) => ({ ...n, selected: true }))]);
      setEdges((es) => [...es, ...flow.edges]);
      // Pasting a whole copied rule brings its description, unless this rule already has one.
      if (pasted.description && !description.trim()) {
        setDescription(pasted.description);
        setShowDescription(true);
      }
      const n = g.nodes.length;
      setStatus({ kind: details.length ? 'error' : 'success', message: `Pasted ${n} node${n === 1 ? '' : 's'}.`, details });
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  }, [search, nodes, edges, defMap, tags, description, screenToFlowPosition, setNodes, setEdges]);

  // Blender shortcuts: Shift+A add, Shift+D duplicate, Home frame all, Ctrl/⌘+A select all. (X / Delete delete via React Flow.)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (search || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return;
      if (e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const rect = wrapper.current?.getBoundingClientRect();
        if (!rect) return;
        const { x, y, inside } = mouse.current;
        openSearch(inside ? x : rect.left + rect.width / 2, inside ? y : rect.top + rect.height / 2);
      } else if (e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelection();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setNodes((ns) => ns.map((n) => ({ ...n, selected: true })));
      } else if (e.key === 'Home') {
        e.preventDefault();
        void fitView({ padding: 0.2, maxZoom: 1, duration: 200 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [search, openSearch, duplicateSelection, fitView, setNodes]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const def = defMap.get(e.dataTransfer.getData('application/x-rule-node'));
    if (def) addNode(def, screenToFlowPosition({ x: e.clientX - 96, y: e.clientY - 12 }));
  };

  const onDoubleClick = (e: ReactMouseEvent) => {
    if ((e.target as HTMLElement).classList.contains('react-flow__pane')) openSearch(e.clientX, e.clientY);
  };

  const save = async () => {
    setSaving(true);
    setStatus(null);
    try {
      const { rule } = await api<{ rule: Rule }>(`${scope.api}/${initial.id}`, { method: 'PUT', body: { name, enabled, description, graph } });
      setSavedSnapshot(JSON.stringify({ name: rule.name, enabled: rule.enabled, description: rule.description, graph }));
      setName(rule.name);
      setDescription(rule.description);
      setStatus({ kind: 'success', message: 'Saved.' });
    } catch (err) {
      setStatus({ kind: 'error', message: err instanceof ApiError ? err.message : errorMessage(err), details: err instanceof ApiError ? err.details : [] });
    } finally {
      setSaving(false);
    }
  };

  return (
    <EditorContext.Provider value={ctx}>
      <div className="-mx-4 -my-6 flex h-[calc(100vh-3.5rem)] flex-col bg-canvas text-stone-200">
        <div className="flex flex-wrap items-center gap-2 border-b border-black bg-surface px-3 py-1.5 text-sm">
          <Link to={scope.route} className="rounded px-2 py-1 text-stone-300 hover:bg-raised">← {scope.title}</Link>
          {scope.isDefaults && <span className="rounded bg-highlight/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-highlight">Default for new users</span>}
          <input
            className="w-64 rounded border border-edge bg-canvas px-2 py-1 text-stone-100 outline-none focus:border-accent"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Rule name"
          />
          <label className="flex items-center gap-1.5 text-stone-300">
            <input type="checkbox" className="h-3.5 w-3.5 accent-accent" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            Enabled
          </label>
          <button
            className={`rounded px-2 py-1 ${showDescription ? 'bg-raised text-stone-100' : 'text-stone-300 hover:bg-raised'}`}
            onClick={() => setShowDescription(!showDescription)}
            title="A note shown with this rule in the rules list"
          >
            📝 Description{!showDescription && description.trim() ? ' •' : ''}
          </button>
          <div className="ml-auto flex items-center gap-2">
            {dirty && <span className="text-xs text-amber-400">Unsaved</span>}
            <span
              className="cursor-help rounded px-2 py-1 text-xs text-stone-400 hover:bg-raised"
              title={'Shift+A or double-click: add node\nDrag a wire to empty space: add connected node\nDrag from a connected input: pick up its wire\nShift+D: duplicate\nCtrl/⌘+A: select all\nCtrl/⌘+C / V: copy / paste (nothing selected copies the whole rule; works between servers)\nX / Delete: delete\nHome: frame all\nMiddle/right drag: pan · Wheel: zoom · Left drag: box select'}
            >
              ⌨ Shortcuts
            </span>
            <button className={`rounded px-3 py-1 ${showTest ? 'bg-accent text-white' : 'bg-widget hover:bg-widget-hover'}`} onClick={() => setShowTest(!showTest)}>
              Test
            </button>
            <button className="rounded bg-accent px-3 py-1 text-white hover:bg-accent-hover disabled:opacity-40" disabled={saving || !dirty} onClick={save}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
        {showDescription && (
          <div className="border-b border-black bg-surface px-3 py-2">
            <textarea
              className="block w-full max-w-3xl resize-y rounded border border-edge bg-canvas px-2 py-1 text-sm text-stone-100 outline-none placeholder:text-stone-500 focus:border-accent"
              rows={2}
              maxLength={2000}
              placeholder="What does this rule do? Shown with it in the rules list."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              aria-label="Rule description"
            />
          </div>
        )}
        {status && (
          <div className="border-b border-black px-3 py-2">
            <Alert kind={status.kind}>
              <p className="font-medium">{status.message}</p>
              {status.details && status.details.length > 0 && <ul className="mt-1 list-disc pl-5">{status.details.map((d) => <li key={d}>{d}</li>)}</ul>}
            </Alert>
          </div>
        )}
        <div className="flex min-h-0 flex-1">
          <Palette defs={defs} onAdd={addFromPalette} />
          <div
            ref={wrapper}
            className="relative min-w-0 flex-1"
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
            onDoubleClick={onDoubleClick}
            onMouseMove={(e) => (mouse.current = { x: e.clientX, y: e.clientY, inside: true })}
            onMouseLeave={() => (mouse.current.inside = false)}
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onConnectStart={onConnectStart}
              onConnectEnd={onConnectEnd}
              isValidConnection={isValidConnection}
              connectionMode={ConnectionMode.Loose}
              connectionLineComponent={ConnectionLine}
              connectionRadius={24}
              deleteKeyCode={['Backspace', 'Delete', 'x', 'X']}
              panOnDrag={[1, 2]}
              selectionOnDrag
              zoomOnDoubleClick={false}
              onPaneClick={() => setSearch(null)}
              onMoveStart={() => setSearch(null)}
              className="dark"
              fitView
              fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
              minZoom={0.2}
              maxZoom={2.5}
              proOptions={{ hideAttribution: true }}
              style={{ background: "#1d1d1d", colorScheme: "dark" }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <Background variant={BackgroundVariant.Lines} gap={28} lineWidth={0.6} color="#2a2a2a" />
              <Controls showInteractive={false} />
              <MiniMap pannable zoomable maskColor="rgba(0,0,0,0.5)" nodeColor="#555" bgColor="#181818" className="!hidden md:!block" />
            </ReactFlow>
            <Legend />
            {nodes.every((n) => n.type === 'note') && !search && <EmptyCanvasHint />}
            {search && (
              <NodeSearch x={search.x} y={search.y} defs={searchDefs} onPick={pickFromSearch} onClose={() => setSearch(null)} />
            )}
          </div>
          {showTest && <TestPanel scope={scope} ruleId={initial.id} graph={graph} tags={tags} onHits={setTestHits} />}
        </div>
      </div>
    </EditorContext.Provider>
  );
}

function Palette({ defs, onAdd }: { defs: NodeTypeDef[]; onAdd: (def: NodeTypeDef) => void }) {
  const [query, setQuery] = useState('');
  const matches = defs.filter((d) => matchesQuery(d, query));
  return (
    <aside className="flex w-52 shrink-0 flex-col border-r border-black bg-panel text-[12px]">
      <div className="border-b border-black p-2">
        <input
          className="w-full rounded-full border border-edge bg-canvas px-3 py-1 text-stone-100 outline-none placeholder:text-stone-500 focus:border-accent"
          placeholder="⌕ Search nodes"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matches[0]) onAdd(matches[0]);
            if (e.key === 'Escape') setQuery('');
          }}
        />
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {matches.length === 0 && <p className="px-2 text-stone-500">No matching nodes</p>}
        {CATEGORIES.map((cat) => {
          const list = matches.filter((d) => d.category === cat);
          if (list.length === 0) return null;
          return (
            <div key={cat} className="mb-2">
              <p className="mb-0.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-stone-500">{CATEGORY_STYLES[cat].label}</p>
              {list.map((d) => (
                <button
                  key={d.type}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-rule-node', d.type);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onClick={() => onAdd(d)}
                  title={d.description}
                  className="flex w-full cursor-grab items-center gap-2 rounded px-2 py-1 text-left text-stone-200 hover:bg-accent"
                >
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: CATEGORY_STYLES[cat].color }} />
                  {d.label}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </aside>
  );
}

function Legend() {
  return (
    <div className="pointer-events-none absolute right-3 top-3 rounded bg-popover/90 px-3 py-2 text-[11px] text-stone-300">
      {(Object.keys(SOCKET_COLORS) as Array<keyof typeof SOCKET_COLORS>).map((t) => (
        <div key={t} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: SOCKET_COLORS[t] }} />
          {SOCKET_LABELS[t]}
        </div>
      ))}
      <div className="mt-1 flex items-center gap-2 border-t border-white/10 pt-1">
        <span className="h-2.5 w-2.5 rotate-45 bg-stone-300" />
        Per item
      </div>
      <Help className="max-w-40 text-[10px] leading-snug text-stone-500">Runs once for each item in the list; read that item with Current Item.</Help>
    </div>
  );
}

/** Shown over an empty canvas: how a rule is built. */
function EmptyCanvasHint() {
  const { shown } = useHelp();
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6" aria-hidden={!shown}>
      <div
        className={`max-w-md rounded-lg bg-popover/90 p-4 text-sm leading-relaxed text-stone-300 transition duration-300 ease-out motion-reduce:transition-none ${
          shown ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
        }`}
      >
        <p className="mb-2 font-medium text-stone-100">Build a rule by wiring nodes left to right</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Start with <b>Clothing Search</b> to get your clean items of one type.</li>
          <li>Narrow the list with <b>List</b> nodes (Filter, Filter by Color, Filter by Tags…), using inputs like <b>Weather</b> or <b>Day Has Tag</b>.</li>
          <li>Choose one item with <b>Pick Random</b> or <b>Pick Index</b>.</li>
          <li>Connect it to <b>Wear This</b>. Its optional <i>Only if</i> input makes the rule apply only on some days.</li>
        </ol>
        <p className="mt-2 text-xs text-stone-400">
          Drag nodes in from the left, or double-click / Shift+A here. Socket colors show what kind of value flows through a
          wire (see the key at top right); only compatible ones connect. Hover a node for what it does, and use Test to try the rule before
          saving.
        </p>
      </div>
    </div>
  );
}

const darkInput = 'w-full rounded border border-edge bg-canvas px-2 py-1 text-stone-100 outline-none focus:border-accent';

function TestPanel({ scope, ruleId, graph, tags, onHits }: { scope: RuleScope; ruleId: number; graph: RuleGraph; tags: Tag[]; onHits: (hits: Map<string, string>) => void }) {
  const [high, setHigh] = useState(45);
  const [low, setLow] = useState(30);
  const [precip, setPrecip] = useState(20);
  const [date, setDate] = useState('');
  const [tagIds, setTagIds] = useState<Set<number>>(new Set());
  const [result, setResult] = useState<RuleTestResponse | null>(null);
  const [error, setError] = useState<{ message: string; details: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => onHits(new Map()), [onHits]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<RuleTestResponse>(`${scope.api}/test`, {
        method: 'POST',
        body: { graph, ruleId, date: date || undefined, dayTagIds: [...tagIds], weather: { high, low, precipChance: precip } },
      });
      setResult(r);
      onHits(new Map(r.picks.map((p) => [p.nodeId, p.item.name])));
    } catch (err) {
      setResult(null);
      onHits(new Map());
      setError({ message: err instanceof ApiError ? err.message : errorMessage(err), details: err instanceof ApiError ? err.details : [] });
    } finally {
      setBusy(false);
    }
  };

  const num = (label: string, value: number, set: (n: number) => void, min: number, max: number) => (
    <label className="block">
      <span className="text-[11px] text-stone-400">{label}</span>
      <NumberInput className={darkInput} value={value} min={min} max={max} onChange={set} />
    </label>
  );

  return (
    <aside className="w-72 shrink-0 space-y-3 overflow-y-auto border-l border-black bg-panel p-3 text-[12px]">
      <h3 className="text-sm font-semibold text-stone-100">Test</h3>
      <Help className="text-[12px]">
        Runs this rule as it is now, unsaved changes included, on {scope.isDefaults ? 'your own wardrobe' : 'your clean clothes'} with the
        weather, date and day tags you set here. Wear This nodes that picked something are outlined in green on the canvas.
      </Help>
      <div className="grid grid-cols-2 gap-2">
        {num('High °F', high, setHigh, -60, 130)}
        {num('Low °F', low, setLow, -60, 130)}
        {num('Precip %', precip, setPrecip, 0, 100)}
        <label className="block">
          <span className="text-[11px] text-stone-400">Date</span>
          <input type="date" className={`${darkInput} px-1 [color-scheme:dark]`} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      {tags.length > 0 && (
        <div>
          <span className="text-[11px] text-stone-400">Day tags</span>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {tags.map((t) => {
              const on = tagIds.has(t.id);
              return (
                <button
                  key={t.id}
                  className="rounded-full border px-2 py-0.5"
                  style={on ? { borderColor: t.color, backgroundColor: `${t.color}33`, color: 'white' } : { borderColor: '#3d3d3d', color: '#a8a29e' }}
                  onClick={() => {
                    const next = new Set(tagIds);
                    if (on) next.delete(t.id);
                    else next.add(t.id);
                    setTagIds(next);
                  }}
                >
                  {t.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <button className="w-full rounded bg-accent py-1.5 text-white hover:bg-accent-hover disabled:opacity-40" disabled={busy} onClick={run}>
        {busy ? 'Running…' : 'Run'}
      </button>
      {error && (
        <Alert>
          {error.message}
          {error.details.length > 0 && <ul className="mt-1 list-disc pl-4">{error.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </Alert>
      )}
      {result && (
        <div className="space-y-3">
          <div>
            <p className="font-medium text-stone-100">This rule</p>
            <Help className="text-[11px] text-stone-500">What this rule picks on its own.</Help>
            {result.picks.length === 0 ? (
              <p className="text-stone-500">Nothing</p>
            ) : (
              result.picks.map((p) => (
                <div key={p.nodeId} className="mt-1 flex items-center gap-2">
                  <ItemThumb item={p.item} size="sm" /> {p.item.name}
                </div>
              ))
            )}
          </div>
          <div>
            <p className="font-medium text-stone-100">{scope.isDefaults ? 'All enabled default rules' : 'All enabled rules'}</p>
            <Help className="text-[11px] text-stone-500">The full outfit once every rule runs in order, so you can see if a higher rule takes the slot first.</Help>
            {result.outfit.items.map((i) => (
              <div key={i.id} className="mt-1 flex items-center gap-2">
                <ItemThumb item={i} size="sm" />
                <div>
                  <p>{i.name}</p>
                  <p className="text-[11px] text-stone-500">{i.reason}</p>
                </div>
              </div>
            ))}
            {result.outfit.warnings.map((w) => <p key={w} className="mt-1 text-amber-400">{w}</p>)}
          </div>
        </div>
      )}
    </aside>
  );
}
