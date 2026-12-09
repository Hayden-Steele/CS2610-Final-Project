import { useEffect, useMemo, useRef, useState } from 'react';
import type { NodeTypeDef } from '../api/types';
import { CATEGORY_STYLES } from './sockets';

export function matchesQuery(def: NodeTypeDef, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    def.label.toLowerCase().includes(q) ||
    def.type.toLowerCase().includes(q) ||
    CATEGORY_STYLES[def.category].label.toLowerCase().includes(q)
  );
}

/** Blender-style search popup for adding a node at a point on the canvas. */
export default function NodeSearch({
  x,
  y,
  defs,
  onPick,
  onClose,
}: {
  x: number;
  y: number;
  defs: NodeTypeDef[];
  onPick: (def: NodeTypeDef) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => defs.filter((d) => matchesQuery(d, query)), [defs, query]);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => setActive(0), [query]);

  return (
    <div
      className="absolute z-20 w-60 overflow-hidden rounded-md border border-black/70 bg-popover/95 text-[12px] text-stone-200 shadow-2xl shadow-black/60"
      style={{ left: x, top: y }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1.5 border-b border-black/60 bg-header px-2 py-1">
        <span className="text-stone-400">⌕</span>
        <input
          ref={input}
          className="w-full bg-transparent py-0.5 outline-none placeholder:text-stone-500"
          placeholder="Search…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onBlur={onClose}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && results[active]) onPick(results[active]);
          }}
        />
      </div>
      <ul className="max-h-72 overflow-y-auto py-1">
        {results.length === 0 && <li className="px-3 py-1 text-stone-500">No matching nodes</li>}
        {results.map((d, i) => (
          <li key={d.type}>
            <button
              className={`flex w-full items-center gap-2 px-3 py-1 text-left ${i === active ? 'bg-accent text-white' : 'hover:bg-raised'}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(d)}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: CATEGORY_STYLES[d.category].color }} />
              <span className="flex-1">{d.label}</span>
              <span className="text-[10px] text-stone-500">{CATEGORY_STYLES[d.category].label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
