import { useState } from 'react';
import { api, errorMessage } from '../api/client';
import { ITEM_TYPE_LABELS, type Item, type LaundryResponse, type WashEvent } from '../api/types';
import { useApi } from '../api/useApi';
import ItemThumb from '../components/ItemThumb';
import { Alert, PageHeader, Spinner } from '../components/ui';
import { formatDate } from '../lib';

export default function LaundryPage() {
  const { data, error, loading, reload } = useApi<LaundryResponse>('/laundry');
  const history = useApi<{ events: WashEvent[] }>('/laundry/history');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const wash = async (ids: number[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await api<{ washed: number }>('/laundry/washed', { method: 'POST', body: { itemIds: ids } });
      setMessage({ kind: 'success', text: `Marked ${r.washed} item${r.washed === 1 ? '' : 's'} as washed.` });
      setSelected(new Set());
      await Promise.all([reload(), history.reload()]);
    } catch (err) {
      setMessage({ kind: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Spinner className="mt-16" />;
  if (error || !data) return <Alert>{error ?? 'Could not load laundry.'}</Alert>;

  return (
    <div>
      <PageHeader
        title="Laundry"
        actions={
          <>
            <button className="btn-secondary" disabled={busy || data.due.length === 0} onClick={() => wash(data.due.map((i) => i.id))}>
              Wash everything due
            </button>
            <button className="btn-primary" disabled={busy || selected.size === 0} onClick={() => wash([...selected])}>
              Mark {selected.size || ''} washed
            </button>
          </>
        }
      />
      {message && <div className="mb-4"><Alert kind={message.kind}>{message.text}</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Section title="Needs washing" count={data.due.length} empty="None">
            {data.due.map((i) => <Row key={i.id} item={i} checked={selected.has(i.id)} onToggle={() => toggle(i.id)} />)}
          </Section>
          <Section title="Coming up" count={data.upcoming.length} empty="None">
            {data.upcoming.map(({ item, dueDate }) => (
              <Row key={item.id} item={item} checked={selected.has(item.id)} onToggle={() => toggle(item.id)} note={`Due ${formatDate(dueDate, { weekday: 'long', month: 'short', day: 'numeric' })}`} />
            ))}
          </Section>
          <Section title="Worn, still wearable" count={data.inUse.length} empty="None">
            {data.inUse.map((i) => <Row key={i.id} item={i} checked={selected.has(i.id)} onToggle={() => toggle(i.id)} />)}
          </Section>
        </div>
        <aside className="card h-fit p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-stone-400">Recent washes</h2>
          {history.data?.events.length ? (
            <ul className="space-y-2">
              {history.data.events.map((e) => (
                <li key={e.id} className="flex items-center gap-2 text-sm">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: e.color }} />
                  <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  <span className="text-xs text-stone-500">{new Date(e.washedAt).toLocaleDateString()}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-stone-400">None</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function Section({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 font-semibold">
        {title} <span className="text-sm font-normal text-stone-500">{count}</span>
      </h2>
      {count === 0 ? <p className="text-sm text-stone-400">{empty}</p> : <div className="card divide-y divide-edge">{children}</div>}
    </section>
  );
}

function Row({ item, checked, onToggle, note }: { item: Item; checked: boolean; onToggle: () => void; note?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-raised">
      <input type="checkbox" className="h-4 w-4 accent-accent" checked={checked} onChange={onToggle} />
      <ItemThumb item={item} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{item.name}</p>
        <p className="text-xs text-stone-400">
          {ITEM_TYPE_LABELS[item.type]} · worn {item.wearCount}/{item.wearLimit}
          {item.lastWashedAt && ` · washed ${new Date(item.lastWashedAt).toLocaleDateString()}`}
        </p>
      </div>
      {note && <span className="rounded-full bg-amber-900/40 px-2 py-0.5 text-xs text-amber-200">{note}</span>}
    </label>
  );
}
