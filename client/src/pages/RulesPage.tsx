import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, errorMessage } from '../api/client';
import type { Rule } from '../api/types';
import { useApi } from '../api/useApi';
import { Alert, EmptyState, Help, Modal, PageHeader, Spinner } from '../components/ui';

/** Where a rules page reads and writes: the user's own rules, or the defaults new accounts get (admin). */
export interface RuleScope {
  /** API path, e.g. /rules */
  api: string;
  /** Page path, e.g. /rules */
  route: string;
  title: string;
  isDefaults: boolean;
}

export const USER_RULES: RuleScope = { api: '/rules', route: '/rules', title: 'Rules', isDefaults: false };
export const DEFAULT_RULES: RuleScope = { api: '/admin/default-rules', route: '/admin/default-rules', title: 'Default rules', isDefaults: true };

export default function RulesPage({ scope = USER_RULES, tabs }: { scope?: RuleScope; tabs?: React.ReactNode }) {
  const { data, setData, error, loading } = useApi<{ rules: Rule[] }>(scope.api);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const navigate = useNavigate();
  const rules = data?.rules ?? [];

  const run = async (fn: () => Promise<void>) => {
    setActionError(null);
    try {
      await fn();
    } catch (err) {
      setActionError(errorMessage(err));
    }
  };

  const move = (index: number, delta: number) =>
    run(async () => {
      const ids = rules.map((r) => r.id);
      const [moved] = ids.splice(index, 1);
      ids.splice(index + delta, 0, moved!);
      setData(await api<{ rules: Rule[] }>(`${scope.api}/order`, { method: 'PUT', body: { ids } }));
    });

  const toggle = (rule: Rule) =>
    run(async () => {
      const { rule: updated } = await api<{ rule: Rule }>(`${scope.api}/${rule.id}`, { method: 'PUT', body: { enabled: !rule.enabled } });
      setData({ rules: rules.map((r) => (r.id === rule.id ? updated : r)) });
    });

  const remove = (rule: Rule) =>
    run(async () => {
      if (!confirm(`Delete the rule "${rule.name}"?`)) return;
      await api(`${scope.api}/${rule.id}`, { method: 'DELETE' });
      setData({ rules: rules.filter((r) => r.id !== rule.id) });
    });

  const create = () =>
    run(async () => {
      const { rule } = await api<{ rule: Rule }>(scope.api, { method: 'POST', body: { name: 'New rule' } });
      navigate(`${scope.route}/${rule.id}`);
    });

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={scope.title}
        actions={
          <>
            {!scope.isDefaults && (
              <button className="btn-secondary" onClick={() => setConfirmingReset(true)}>Reset to defaults</button>
            )}
            <button className="btn-primary" onClick={create}>+ New rule</button>
          </>
        }
      />
      {tabs}
      {scope.isDefaults && (
        <Help className="mb-4">
          New accounts start with a copy of these rules, in this order and switched on or off as set here. Changes don't affect existing accounts.
        </Help>
      )}
      {!scope.isDefaults && (
        <Help className="mb-4">
          Rules decide what goes in your outfit. Each one is a small graph of nodes: it looks at your clean clothes, the weather, the date
          and the day's tags, then hands items to a Wear This node. Every day they run from top to bottom, and a slot goes to the first rule
          that fills it, so rules higher up win. Use the arrows to change the order, and untick On to skip a rule without deleting it.
        </Help>
      )}
      {(error || actionError) && <div className="mb-4"><Alert>{error ?? actionError}</Alert></div>}
      {loading && !data ? (
        <Spinner />
      ) : rules.length === 0 ? (
        <EmptyState title="No rules">
          {scope.isDefaults
            ? 'New accounts will start with no rules.'
            : "Without rules every outfit is just a random clean shirt and pants. Add one with + New rule, or reset to the defaults."}
        </EmptyState>
      ) : (
        <ol className="space-y-2">
          {rules.map((rule, i) => (
            <li key={rule.id} className={`card flex items-center gap-3 p-3 ${rule.enabled ? '' : 'opacity-60'}`}>
              <span className="w-6 text-center text-sm font-semibold text-stone-500">{i + 1}</span>
              <div className="flex flex-col">
                <button className="btn-ghost px-1.5 py-0 text-xs" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">▲</button>
                <button className="btn-ghost px-1.5 py-0 text-xs" disabled={i === rules.length - 1} onClick={() => move(i, 1)} aria-label="Move down">▼</button>
              </div>
              <Link to={`${scope.route}/${rule.id}`} className="min-w-0 flex-1">
                <p className="truncate font-medium hover:text-accent-fg">{rule.name}</p>
                {rule.description && <p className="line-clamp-3 whitespace-pre-line text-sm text-stone-400">{rule.description}</p>}
                <p className="text-xs text-stone-500">
                  {rule.graph.nodes.filter((n) => n.type !== 'note').length} nodes · {new Date(rule.updatedAt).toLocaleDateString()}
                </p>
              </Link>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-stone-300">
                <input type="checkbox" className="h-4 w-4 accent-accent" checked={rule.enabled} onChange={() => toggle(rule)} />
                On
              </label>
              <Link to={`${scope.route}/${rule.id}`} className="btn-secondary">Edit</Link>
              <button className="btn-ghost text-rose-400" onClick={() => remove(rule)}>Delete</button>
            </li>
          ))}
        </ol>
      )}
      {confirmingReset && (
        <ResetRulesModal
          count={rules.length}
          onClose={() => setConfirmingReset(false)}
          onReset={(rules) => {
            setData({ rules });
            setActionError(null);
            setConfirmingReset(false);
          }}
        />
      )}
    </div>
  );
}

function ResetRulesModal({ count, onClose, onReset }: { count: number; onClose: () => void; onReset: (rules: Rule[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = async () => {
    setBusy(true);
    setError(null);
    try {
      onReset((await api<{ rules: Rule[] }>('/rules/reset', { method: 'POST' })).rules);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="Reset rules to defaults?" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p>
          This permanently deletes {count === 0 ? 'your rules' : <span className="font-semibold text-stone-100">all {count} of your rules</span>}
          , including any changes you've made to them, and replaces them with the default rules that new accounts start with.
        </p>
        <p className="text-stone-400">This can't be undone. To keep a rule, open it and copy it first (Ctrl/⌘+C), so you can paste it back afterwards.</p>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose} autoFocus>Cancel</button>
          <button className="btn-danger" disabled={busy} onClick={reset}>{busy ? 'Resetting…' : 'Delete my rules and reset'}</button>
        </div>
      </div>
    </Modal>
  );
}
