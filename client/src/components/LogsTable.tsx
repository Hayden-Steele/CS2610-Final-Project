import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api/client';
import type { LogEntry, LogsResponse } from '../api/types';
import { Alert, Spinner } from './ui';

interface Filters {
  user: string;
  action: string;
  method: string;
  status: string;
  ip: string;
  q: string;
  from: string;
  to: string;
}

const EMPTY: Filters = { user: '', action: '', method: '', status: '', ip: '', q: '', from: '', to: '' };
const PAGE = 100;

const STATUS_STYLES: Record<string, string> = {
  '2': 'bg-emerald-900/60 text-emerald-200',
  '3': 'bg-sky-900/60 text-sky-200',
  '4': 'bg-amber-900/60 text-amber-200',
  '5': 'bg-rose-900/60 text-rose-200',
};

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Filterable, paginated activity log table. Pass userId to show one user's history. */
export default function LogsTable({ userId }: { userId?: number }) {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const debounced = useDebounced(filters);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [actions, setActions] = useState<string[]>([]);

  useEffect(() => {
    api<{ actions: Array<{ action: string }> }>('/admin/logs/actions')
      .then((r) => {
        const names = r.actions.map((a) => a.action);
        const prefixes = [...new Set(names.map((a) => `${a.split('.')[0]}.`))];
        setActions([...prefixes, ...names].sort());
      })
      .catch(() => {});
  }, []);

  const queryString = useMemo(() => {
    const p = new URLSearchParams({ limit: String(PAGE) });
    if (userId) p.set('userId', String(userId));
    for (const [k, v] of Object.entries(debounced)) {
      if (!v) continue;
      p.set(k, k === 'from' || k === 'to' ? new Date(v).toISOString() : v);
    }
    return p.toString();
  }, [debounced, userId]);

  const load = useCallback(
    async (before?: number) => {
      setLoading(true);
      try {
        const r = await api<LogsResponse>(`/admin/logs?${queryString}${before ? `&before=${before}` : ''}`);
        setLogs((prev) => (before ? [...prev, ...r.logs] : r.logs));
        setTotal(r.total);
        setCursor(r.nextCursor);
        setError(null);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [queryString],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const set = (key: keyof Filters, value: string) => setFilters((f) => ({ ...f, [key]: value }));
  const active = Object.values(filters).some(Boolean);
  const toggle = (id: number) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };

  return (
    <div className="card overflow-hidden">
      <div className="grid gap-2 border-b border-black/50 bg-header p-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        {!userId && <input className="input" placeholder="User email" value={filters.user} onChange={(e) => set('user', e.target.value)} />}
        <input className="input" placeholder="Action" list="log-actions" value={filters.action} onChange={(e) => set('action', e.target.value)} />
        <datalist id="log-actions">{actions.map((a) => <option key={a} value={a} />)}</datalist>
        <select className="input" value={filters.method} onChange={(e) => set('method', e.target.value)}>
          <option value="">Any method</option>
          {['GET', 'POST', 'PUT', 'DELETE'].map((m) => <option key={m}>{m}</option>)}
        </select>
        <select className="input" value={filters.status} onChange={(e) => set('status', e.target.value)}>
          <option value="">Any status</option>
          {['2xx', '3xx', '4xx', '5xx'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <input className="input" placeholder="IP address" value={filters.ip} onChange={(e) => set('ip', e.target.value)} />
        <input className="input" placeholder="Search path / details" value={filters.q} onChange={(e) => set('q', e.target.value)} />
        <input className="input" type="datetime-local" title="From" value={filters.from} onChange={(e) => set('from', e.target.value)} />
        <input className="input" type="datetime-local" title="To" value={filters.to} onChange={(e) => set('to', e.target.value)} />
      </div>
      <div className="flex items-center gap-3 border-b border-black/50 px-3 py-2 text-sm">
        <span className="text-stone-400">{total.toLocaleString()} entries</span>
        {active && <button className="btn-ghost px-2 py-0.5 text-xs" onClick={() => setFilters(EMPTY)}>Clear filters</button>}
        <button className="btn-secondary ml-auto px-2.5 py-1 text-xs" onClick={() => load()} disabled={loading}>↻ Refresh</button>
      </div>
      {error && <div className="p-3"><Alert>{error}</Alert></div>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-panel text-[11px] uppercase tracking-wide text-stone-500">
            <tr>
              {['Time', !userId && 'User', 'IP', 'Method', 'Path', 'Status', 'Action', 'ms'].filter(Boolean).map((h) => (
                <th key={h as string} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-black/40">
            {logs.map((l) => (
              <Fragment key={l.id}>
                <tr className="cursor-pointer hover:bg-raised/60" onClick={() => toggle(l.id)}>
                  <td className="whitespace-nowrap px-3 py-1.5 text-stone-400">{new Date(l.createdAt).toLocaleString()}</td>
                  {!userId && (
                    <td className="max-w-48 truncate px-3 py-1.5">
                      {l.userId ? (
                        <Link to={`/admin/users/${l.userId}`} className="text-accent-fg hover:underline" onClick={(e) => e.stopPropagation()}>
                          {l.userEmail ?? `#${l.userId}`}
                        </Link>
                      ) : (
                        <span className="text-stone-500">{l.userEmail ?? '—'}</span>
                      )}
                    </td>
                  )}
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono">
                    {l.ip ? (
                      <button className="hover:text-accent-fg" onClick={(e) => { e.stopPropagation(); set('ip', l.ip!); }}>{l.ip}</button>
                    ) : '—'}
                  </td>
                  <td className="px-3 py-1.5 font-mono text-stone-300">{l.method ?? '—'}</td>
                  <td className="max-w-64 truncate px-3 py-1.5 font-mono text-stone-300" title={l.path ?? ''}>{l.path ?? '—'}</td>
                  <td className="px-3 py-1.5">
                    {l.status !== null ? (
                      <span className={`rounded px-1.5 py-0.5 font-mono ${STATUS_STYLES[String(l.status)[0]!] ?? 'bg-raised'}`}>{l.status}</span>
                    ) : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5">
                    <button className="rounded bg-raised px-1.5 py-0.5 hover:bg-widget" onClick={(e) => { e.stopPropagation(); set('action', l.action); }}>
                      {l.action}
                    </button>
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono text-stone-400">{l.durationMs ?? ''}</td>
                </tr>
                {expanded.has(l.id) && (
                  <tr className="bg-canvas/60">
                    <td colSpan={8} className="px-3 py-2">
                      <dl className="grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-[8rem_1fr]">
                        <dt className="text-stone-500">Log ID</dt><dd className="font-mono">{l.id}</dd>
                        {l.entityType && (<><dt className="text-stone-500">Entity</dt><dd className="font-mono">{l.entityType} {l.entityId}</dd></>)}
                        <dt className="text-stone-500">Path</dt><dd className="break-all font-mono">{l.path ?? '—'}</dd>
                        <dt className="text-stone-500">User agent</dt><dd className="break-all">{l.userAgent ?? '—'}</dd>
                        <dt className="text-stone-500">Details</dt>
                        <dd><pre className="max-h-80 overflow-auto rounded bg-popover p-2 font-mono text-[11px] text-stone-300">{l.details ? JSON.stringify(l.details, null, 2) : '—'}</pre></dd>
                      </dl>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {loading && <Spinner />}
      {!loading && logs.length === 0 && <p className="p-6 text-center text-sm text-stone-500">No entries</p>}
      {cursor && !loading && (
        <div className="border-t border-black/50 p-2 text-center">
          <button className="btn-secondary" onClick={() => load(cursor)}>Load more</button>
        </div>
      )}
    </div>
  );
}
