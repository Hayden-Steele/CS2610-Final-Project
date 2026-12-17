import { useState } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router';
import { api, errorMessage } from '../api/client';
import type { AdminUser } from '../api/types';
import { useApi } from '../api/useApi';
import { useAuth } from '../auth/AuthContext';
import LogsTable from '../components/LogsTable';
import StorageLimitForm from '../components/StorageLimitForm';
import { Alert, EmptyState, Help, Modal, PageHeader, Spinner } from '../components/ui';
import { formatBytes, formatDateTime } from '../lib';

export function AdminTabs() {
  const cls = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-accent text-white' : 'text-stone-300 hover:bg-raised'}`;
  return (
    <div className="mb-5 flex gap-1">
      <NavLink to="/admin" end className={cls}>Users</NavLink>
      <NavLink to="/admin/default-rules" className={cls}>Default rules</NavLink>
      <NavLink to="/admin/logs" className={cls}>Logs</NavLink>
      <NavLink to="/admin/settings" className={cls}>Settings</NavLink>
    </div>
  );
}

function AdminBadge() {
  return <span className="rounded bg-highlight/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-highlight">Admin</span>;
}

/** Stacked bar: database / photos / logs. */
function UsageBar({ bytes, max }: { bytes: AdminUser['bytes']; max: number }) {
  const pct = (n: number) => `${max ? (n / max) * 100 : 0}%`;
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-field" title={`Database ${formatBytes(bytes.database)} · Photos ${formatBytes(bytes.images)} · Logs ${formatBytes(bytes.logs)}`}>
      <span className="bg-accent" style={{ width: pct(bytes.database) }} />
      <span className="bg-teal-500" style={{ width: pct(bytes.images) }} />
      <span className="bg-stone-500" style={{ width: pct(bytes.logs) }} />
    </div>
  );
}

// ---------- users list ----------

export function AdminUsersPage() {
  const [q, setQ] = useState('');
  const { data, error, loading } = useApi<{ users: AdminUser[] }>(`/admin/users${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
  const navigate = useNavigate();
  const users = data?.users ?? [];
  const max = Math.max(1, ...users.map((u) => u.bytes.total));
  const totals = users.reduce((t, u) => t + u.bytes.total, 0);

  return (
    <div>
      <PageHeader title="Admin" />
      <AdminTabs />
      <Help className="mb-3">
        Every account on this server. Storage is the space each user takes up: their rows in the database, their clothing photos and their
        activity logs. Click a user to see details, reset their password, change their photo limit or delete them.
      </Help>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input className="input max-w-xs" placeholder="Search email or name" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="text-sm text-stone-400">
          {users.length} users · {formatBytes(totals)}
        </span>
        <span className="ml-auto flex items-center gap-3 text-xs text-stone-400">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-accent" /> Database</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-teal-500" /> Photos</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-stone-500" /> Logs</span>
        </span>
      </div>
      {error && <Alert>{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : users.length === 0 ? (
        <EmptyState title="No users" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-panel text-[11px] uppercase tracking-wide text-stone-500">
              <tr>
                {['User', 'Items', 'Rules', 'Outfits', 'Logs', 'Storage', 'Last active', 'Joined'].map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-black/40">
              {users.map((u) => (
                <tr key={u.id} className="cursor-pointer hover:bg-raised/60" onClick={() => navigate(`/admin/users/${u.id}`)}>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-stone-100">{u.email}</span>
                      {u.isAdmin && <AdminBadge />}
                    </div>
                    {u.displayName && <div className="text-xs text-stone-400">{u.displayName}</div>}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{u.counts.items}</td>
                  <td className="px-3 py-2 tabular-nums">{u.counts.rules}</td>
                  <td className="px-3 py-2 tabular-nums">{u.counts.outfits}</td>
                  <td className="px-3 py-2 tabular-nums">{u.counts.logs.toLocaleString()}</td>
                  <td className="w-44 px-3 py-2">
                    <div className="mb-1 tabular-nums">{formatBytes(u.bytes.total)}</div>
                    <UsageBar bytes={u.bytes} max={max} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-stone-400">{formatDateTime(u.lastActivityAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-stone-400">{new Date(u.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------- one user ----------

export function AdminUserPage() {
  const { id } = useParams();
  const { user: me } = useAuth();
  const navigate = useNavigate();
  const { data, setData, error, loading } = useApi<{ user: AdminUser }>(`/admin/users/${id}`);
  const [modal, setModal] = useState<'reset' | 'delete' | null>(null);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  if (loading && !data) return <Spinner className="mt-16" />;
  if (error || !data) return <Alert>{error ?? 'User not found'}</Alert>;
  const u = data.user;
  const isMe = me?.id === u.id;

  const toggleAdmin = async () => {
    setMessage(null);
    try {
      setData(await api<{ user: AdminUser }>(`/admin/users/${u.id}/admin`, { method: 'PUT', body: { isAdmin: !u.isAdmin } }));
    } catch (err) {
      setMessage({ kind: 'error', text: errorMessage(err) });
    }
  };

  const rows: Array<[string, number, number | null]> = [
    ['Items', u.counts.items, u.bytes.items],
    ['Photos', u.counts.items, u.bytes.images],
    ['Rules', u.counts.rules, u.bytes.rules],
    ['Outfits', u.counts.outfits, u.bytes.outfits],
    ['Wash events', u.counts.washEvents, null],
    ['Tags', u.counts.tags, null],
    ['Profile, washes, tags', 0, u.bytes.other],
    ['Activity logs', u.counts.logs, u.bytes.logs],
  ];

  return (
    <div>
      <Link to="/admin" className="btn-ghost mb-3 -ml-3">← Users</Link>
      <PageHeader
        title={u.email}
        help={isMe ? "This is your own account, so you can't remove your admin access or delete it here." : undefined}
        actions={
          <>
            <button className="btn-secondary" onClick={() => setModal('reset')}>Reset password</button>
            <button className="btn-secondary" disabled={isMe} onClick={toggleAdmin}>{u.isAdmin ? 'Remove admin' : 'Make admin'}</button>
            <button className="btn-danger" disabled={isMe} onClick={() => setModal('delete')}>Delete user</button>
          </>
        }
      />
      {message && <div className="mb-4"><Alert kind={message.kind}>{message.text}</Alert></div>}

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <h2 className="mb-3 flex items-center gap-2 font-semibold">Account {u.isAdmin && <AdminBadge />}</h2>
          <dl className="grid grid-cols-[9rem_1fr] gap-y-1.5 text-sm">
            <dt className="text-stone-400">ID</dt><dd className="font-mono">{u.id}</dd>
            <dt className="text-stone-400">Name</dt><dd>{u.displayName || '—'}</dd>
            <dt className="text-stone-400">Location</dt><dd>{u.locationName ?? '—'}</dd>
            <dt className="text-stone-400">Time zone</dt><dd>{u.timezone}</dd>
            <dt className="text-stone-400">Joined</dt><dd>{formatDateTime(u.createdAt)}</dd>
            <dt className="text-stone-400">Last login</dt><dd>{formatDateTime(u.lastLoginAt)}</dd>
            <dt className="text-stone-400">Last activity</dt><dd>{formatDateTime(u.lastActivityAt)}</dd>
          </dl>
        </section>
        <section className="card p-4">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-semibold">Data usage</h2>
            <span className="text-lg font-semibold tabular-nums">{formatBytes(u.bytes.total)}</span>
          </div>
          <UsageBar bytes={u.bytes} max={u.bytes.total} />
          <table className="mt-3 w-full text-sm">
            <tbody className="divide-y divide-black/30">
              {rows.map(([label, count, bytes]) => (
                <tr key={label}>
                  <td className="py-1 text-stone-300">{label}</td>
                  <td className="py-1 text-right tabular-nums text-stone-400">{count ? count.toLocaleString() : ''}</td>
                  <td className="w-24 py-1 text-right tabular-nums">{bytes !== null ? formatBytes(bytes) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="card mb-6 p-4">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Photo storage limit</h2>
          <span className="text-sm tabular-nums text-stone-400">
            {formatBytes(u.bytes.images)} used{u.uploadLimit !== null && ` of ${formatBytes(u.uploadLimit)}`}
          </span>
        </div>
        {u.uploadLimit !== null && (
          <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-field">
            <span
              className={`block h-full ${u.bytes.images > u.uploadLimit ? 'bg-rose-500' : 'bg-teal-500'}`}
              style={{ width: `${u.uploadLimit ? Math.min(100, (u.bytes.images / u.uploadLimit) * 100) : 100}%` }}
            />
          </div>
        )}
        <StorageLimitForm
          key={u.uploadLimit ?? 'none'}
          value={u.uploadLimit}
          onSave={async (uploadLimit) => setData(await api<{ user: AdminUser }>(`/admin/users/${u.id}/upload-limit`, { method: 'PUT', body: { uploadLimit } }))}
        />
        <p className="mt-2 text-xs text-stone-500">Limits new photo uploads. Photos already stored are kept even if they are over the limit.</p>
      </section>

      <h2 className="font-semibold">Activity</h2>
      <Help className="mb-2 text-xs">Every request this user made to the API, newest first. Click a row for its details.</Help>
      <LogsTable userId={u.id} />

      {modal === 'reset' && <ResetPasswordModal user={u} onClose={() => setModal(null)} />}
      {modal === 'delete' && (
        <DeleteUserModal
          user={u}
          onClose={() => setModal(null)}
          onDeleted={() => navigate('/admin', { replace: true })}
        />
      )}
    </div>
  );
}

function ResetPasswordModal({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const [mode, setMode] = useState<'generate' | 'set'>('generate');
  const [password, setPassword] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ password: string | null }>(`/admin/users/${user.id}/reset-password`, {
        method: 'POST',
        body: mode === 'set' ? { password } : {},
      });
      setResult(r.password);
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Reset password · ${user.email}`} onClose={onClose}>
      {done ? (
        <div className="space-y-3">
          <Alert kind="success">Password reset. The user has been signed out everywhere.</Alert>
          {result && (
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-md bg-field px-3 py-2 font-mono text-stone-100">{result}</code>
              <button className="btn-secondary" onClick={() => navigator.clipboard?.writeText(result)}>Copy</button>
            </div>
          )}
          <div className="flex justify-end"><button className="btn-primary" onClick={onClose}>Done</button></div>
        </div>
      ) : (
        <div className="space-y-3">
          <Help>
            The user's old password stops working and they're signed out on every device. A generated password is shown once, so copy it
            and send it to them.
          </Help>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" className="accent-accent" checked={mode === 'generate'} onChange={() => setMode('generate')} />
            Generate a temporary password
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" className="accent-accent" checked={mode === 'set'} onChange={() => setMode('set')} />
            Set a password
          </label>
          {mode === 'set' && (
            <input className="input" type="text" autoComplete="off" placeholder="New password (8+ characters)" value={password} onChange={(e) => setPassword(e.target.value)} />
          )}
          {error && <Alert>{error}</Alert>}
          <div className="flex justify-end gap-2">
            <button className="btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={busy || (mode === 'set' && password.length < 8)} onClick={submit}>Reset</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function DeleteUserModal({ user, onClose, onDeleted }: { user: AdminUser; onClose: () => void; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      await api(`/admin/users/${user.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="Delete user" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p>
          Permanently deletes <span className="font-semibold text-stone-100">{user.email}</span> with {user.counts.items} items,{' '}
          {user.counts.rules} rules, {user.counts.outfits} outfits and all photos ({formatBytes(user.bytes.images)}). Activity logs are kept.
        </p>
        <p className="text-stone-400">Type the email address to confirm.</p>
        <input className="input" placeholder={user.email} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-danger" disabled={busy || confirm !== user.email} onClick={remove}>Delete</button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- logs ----------

export function AdminLogsPage() {
  return (
    <div>
      <PageHeader title="Admin" />
      <AdminTabs />
      <Help className="mb-3">
        A record of every request to the API: who made it, what it did and whether it worked. Filter by user, action, status or IP, click an
        IP or action to filter by it, and click a row to see the full details.
      </Help>
      <LogsTable />
    </div>
  );
}

// ---------- site settings ----------

export function AdminSettingsPage() {
  const { data, setData, error, loading } = useApi<{ settings: { defaultUploadLimit: number | null } }>('/admin/settings');
  return (
    <div>
      <PageHeader title="Admin" />
      <AdminTabs />
      {error && <Alert>{error}</Alert>}
      {loading && !data ? (
        <Spinner />
      ) : data ? (
        <section className="card max-w-2xl p-4">
          <h2 className="mb-1 font-semibold">Default photo storage limit</h2>
          <p className="mb-3 text-sm text-stone-400">
            How much space new accounts get for clothing photos. It's copied to each account when it's created; change one user's limit
            on their page under Users. Changing this doesn't affect existing accounts.
          </p>
          <StorageLimitForm
            key={data.settings.defaultUploadLimit ?? 'none'}
            value={data.settings.defaultUploadLimit}
            onSave={async (defaultUploadLimit) => setData(await api('/admin/settings', { method: 'PUT', body: { defaultUploadLimit } }))}
          />
        </section>
      ) : null}
    </div>
  );
}
