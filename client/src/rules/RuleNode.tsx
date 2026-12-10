import { Handle, Position, useReactFlow, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { FieldDef, SocketDef } from '../api/types';
import NumberInput from '../components/NumberInput';
import { useEditor } from './EditorContext';
import { CATEGORY_STYLES, SOCKET_COLORS, SOCKET_LABELS, inHandle, outHandle } from './sockets';

const handleStyle = (socket: SocketDef) =>
  socket.field
    ? // Per-item inputs are diamonds, like Blender's field sockets.
      { width: 12, height: 12, background: SOCKET_COLORS[socket.type], border: 'none', borderRadius: 0, clipPath: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)' }
    : { width: 10, height: 10, background: SOCKET_COLORS[socket.type], border: '1.5px solid #1a1a1a' };

const inputCls =
  'nodrag nowheel w-full min-w-0 rounded-[3px] border border-edge bg-widget px-1.5 py-[1px] text-[11px] text-stone-100 outline-none hover:bg-widget-hover focus:border-accent focus:bg-field';

function FieldInput({ field, value, onChange }: { field: FieldDef; value: unknown; onChange: (v: string | number) => void }) {
  const { tags } = useEditor();

  if (field.kind === 'tag') {
    const current = typeof value === 'number' ? value : '';
    const missing = current !== '' && !tags.some((t) => t.id === current);
    return (
      <select className={inputCls} value={String(current)} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}>
        <option value="">— choose —</option>
        {missing && <option value={String(current)}>(deleted tag)</option>}
        {tags.map((t) => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
      </select>
    );
  }
  if (field.kind === 'color') {
    const v = typeof value === 'string' ? value : String(field.default);
    return (
      <input
        type="color"
        className="nodrag h-5 w-full min-w-0 cursor-pointer rounded-[3px] border border-[#3d3d3d] bg-widget p-0"
        value={v}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (field.kind === 'select') {
    return (
      <select className={inputCls} value={String(value ?? field.default)} onChange={(e) => onChange(e.target.value)}>
        {field.options?.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    );
  }
  const n = typeof value === 'number' && Number.isFinite(value) ? value : Number(field.default);
  return (
    <NumberInput
      className={`${inputCls} text-center`}
      value={n}
      step={field.step ?? 'any'}
      min={field.min}
      max={field.max}
      onChange={onChange}
    />
  );
}

function RuleNode({ id, type, data, selected }: NodeProps) {
  const { defs, connectedInputs, testHits } = useEditor();
  const { updateNodeData } = useReactFlow();
  const def = defs.get(type);
  if (!def) return <div className="rounded bg-rose-900 p-2 text-xs text-white">Unknown node “{type}”</div>;

  const setField = (fieldId: string, value: string | number) => updateNodeData(id, { [fieldId]: value });
  const socketFields = new Map(def.fields.filter((f) => f.socket).map((f) => [f.socket!, f]));
  const plainFields = def.fields.filter((f) => !f.socket);
  const hit = testHits.get(id);

  return (
    <div
      className={`w-48 rounded-md bg-surface/95 text-[11px] text-stone-200 shadow-lg shadow-black/40 outline ${
        selected ? 'outline-2 outline-highlight' : hit ? 'outline-2 outline-emerald-400' : 'outline-1 outline-black/60'
      }`}
      title={def.description}
    >
      <div className="rounded-t-md px-2 py-1 font-medium text-white" style={{ backgroundColor: CATEGORY_STYLES[def.category].color }}>
        {def.label}
      </div>
      <div className="space-y-[3px] py-1.5">
        {def.outputs.map((s) => (
          <div key={s.id} className="relative flex h-5 items-center justify-end px-3">
            {s.label}
            <Handle type="source" position={Position.Right} id={outHandle(s.id)} style={handleStyle(s)} title={s.field ? `${SOCKET_LABELS[s.type]}, per item` : SOCKET_LABELS[s.type]} />
          </div>
        ))}
        {plainFields.map((f) => (
          <div key={f.id} className="flex items-center gap-1.5 px-3">
            <span className="w-14 shrink-0 truncate text-stone-400">{f.label}</span>
            <FieldInput field={f} value={data[f.id]} onChange={(v) => setField(f.id, v)} />
          </div>
        ))}
        {def.inputs.map((s) => {
          const inline = socketFields.get(s.id);
          const connected = connectedInputs.has(`${id}:${s.id}`);
          return (
            <div key={s.id} className="relative flex h-5 items-center px-3">
              <Handle type="target" position={Position.Left} id={inHandle(s.id)} style={handleStyle(s)} title={s.field ? `${SOCKET_LABELS[s.type]}, per item` : SOCKET_LABELS[s.type]} />
              {inline && !connected ? (
                <div className="flex w-full items-center gap-1.5">
                  <span className="w-14 shrink-0 truncate">{s.label}</span>
                  <FieldInput field={inline} value={data[inline.id]} onChange={(v) => setField(inline.id, v)} />
                </div>
              ) : (
                <span>{s.label}</span>
              )}
            </div>
          );
        })}
        {hit && <div className="mx-2 mt-1 truncate rounded bg-emerald-900/60 px-2 py-0.5 text-emerald-200">✓ {hit}</div>}
      </div>
    </div>
  );
}

export default memo(RuleNode);
