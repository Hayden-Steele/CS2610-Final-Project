import { useState } from 'react';
import { api, errorMessage } from '../api/client';
import { Alert } from './ui';

export const TAG_COLORS = ['#6366f1', '#0ea5e9', '#14b8a6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#78716c'];

interface TagLike {
  id: number;
  name: string;
  color: string;
}

export function TagChip({ tag, active = true, onClick, small }: { tag: TagLike; active?: boolean; onClick?: () => void; small?: boolean }) {
  const cls = `inline-flex items-center gap-1 rounded-full border font-medium transition ${small ? 'px-1.5 py-0 text-[10px]' : 'px-2.5 py-0.5 text-xs'}`;
  const style = active
    ? { backgroundColor: `${tag.color}33`, borderColor: `${tag.color}99`, color: '#f5f5f4' }
    : { backgroundColor: 'var(--color-field)', borderColor: 'var(--color-edge)', color: '#a8a29e' };
  const content = (
    <>
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: tag.color }} />
      {tag.name}
    </>
  );
  return onClick ? (
    <button type="button" className={`${cls} hover:opacity-80`} style={style} onClick={onClick}>
      {content}
    </button>
  ) : (
    <span className={cls} style={style}>{content}</span>
  );
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {TAG_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={c}
          className={`h-6 w-6 rounded-full ${value === c ? 'ring-2 ring-white ring-offset-2 ring-offset-surface' : ''}`}
          style={{ backgroundColor: c }}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  );
}

/** Inline create / rename / recolor / delete list for a tag collection (clothing or day tags). */
export function TagEditor<T extends TagLike>({
  endpoint,
  tags,
  onChange,
  extra,
}: {
  endpoint: '/tags' | '/day-tags';
  tags: T[];
  onChange: () => void;
  extra?: (tag: T) => React.ReactNode;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(TAG_COLORS[0]!);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState({ name: '', color: '' });
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      onChange();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    }
  };

  return (
    <div className="space-y-3">
      {error && <Alert>{error}</Alert>}
      <ul className="divide-y divide-edge">
        {tags.map((tag) => (
          <li key={tag.id} className="py-2">
            {editing === tag.id ? (
              <form
                className="space-y-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await run(() => api(`${endpoint}/${tag.id}`, { method: 'PUT', body: draft }))) setEditing(null);
                }}
              >
                <input className="input" value={draft.name} maxLength={40} required onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                <ColorPicker value={draft.color} onChange={(c) => setDraft({ ...draft, color: c })} />
                <div className="flex gap-2">
                  <button className="btn-primary">Save</button>
                  <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <TagChip tag={tag} />
                <div className="flex-1">{extra?.(tag)}</div>
                <button className="btn-ghost px-2 py-1 text-xs" onClick={() => { setEditing(tag.id); setDraft({ name: tag.name, color: tag.color }); }}>
                  Edit
                </button>
                <button
                  className="btn-ghost px-2 py-1 text-xs text-rose-400"
                  onClick={() => confirm(`Delete the tag "${tag.name}"?`) && run(() => api(`${endpoint}/${tag.id}`, { method: 'DELETE' }))}
                >
                  Delete
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <form
        className="space-y-2 border-t border-edge pt-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => api(endpoint, { method: 'POST', body: { name, color } }))) setName('');
        }}
      >
        <div className="flex gap-2">
          <input className="input" placeholder="New tag" value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} />
          <button className="btn-primary shrink-0">Add</button>
        </div>
        <ColorPicker value={color} onChange={setColor} />
      </form>
    </div>
  );
}
