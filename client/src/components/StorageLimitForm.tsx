import { useState } from 'react';
import { errorMessage } from '../api/client';
import { Alert } from './ui';

const MB = 1024 * 1024;

/** Edits a photo storage limit in MB. `null` means no limit. */
export default function StorageLimitForm({ value, onSave }: { value: number | null; onSave: (bytes: number | null) => Promise<void> }) {
  const [unlimited, setUnlimited] = useState(value === null);
  const [mb, setMb] = useState(value === null ? '100' : String(Math.round((value / MB) * 100) / 100));
  const [status, setStatus] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const parsed = Number(mb);
  const valid = unlimited || (mb.trim() !== '' && Number.isFinite(parsed) && parsed >= 0 && parsed <= 1024 * 1024);
  const bytes = unlimited ? null : Math.round(parsed * MB);
  const changed = bytes !== value;

  const save = async () => {
    setBusy(true);
    setStatus(null);
    try {
      await onSave(bytes);
      setStatus({ kind: 'success', text: 'Saved.' });
    } catch (err) {
      setStatus({ kind: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-accent" checked={unlimited} onChange={(e) => setUnlimited(e.target.checked)} />
          No limit
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="number"
            className="input w-28"
            min={0}
            step="any"
            disabled={unlimited}
            value={mb}
            onChange={(e) => setMb(e.target.value)}
            aria-label="Limit in MB"
          />
          MB
        </label>
        <button className="btn-primary" disabled={busy || !valid || !changed} onClick={save}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      {!valid && <p className="text-sm text-rose-400">Enter a size of 0 MB or more.</p>}
      {status && <Alert kind={status.kind}>{status.text}</Alert>}
    </div>
  );
}
