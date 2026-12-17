import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import type { User } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Alert, Help, PageHeader } from '../components/ui';

interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

const ZONES = Intl.supportedValuesOf?.('timeZone') ?? ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'];

export default function SettingsPage() {
  const { user, setUser } = useAuth();
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [timezone, setTimezone] = useState(user?.timezone ?? 'America/Denver');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [lat, setLat] = useState(user?.latitude?.toString() ?? '');
  const [lon, setLon] = useState(user?.longitude?.toString() ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'success' | 'info'; text: string } | null>(null);

  const saveSettings = async (body: Record<string, unknown>, success: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const { settings } = await api<{ settings: User }>('/settings', { method: 'PUT', body });
      setUser(settings);
      setLat(settings.latitude?.toString() ?? '');
      setLon(settings.longitude?.toString() ?? '');
      setMessage({ kind: 'success', text: success });
    } catch (err) {
      setMessage({ kind: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const setLocation = (latitude: number, longitude: number) =>
    saveSettings({ location: { latitude, longitude } }, 'Location saved.');

  const searchPlaces = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const r = await api<{ results: Place[] }>(`/settings/geocode?q=${encodeURIComponent(search)}`);
      setResults(r.results);
    } catch (err) {
      setMessage({ kind: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) return setMessage({ kind: 'error', text: 'Your browser does not support location.' });
    setMessage({ kind: 'info', text: 'Locating…' });
    navigator.geolocation.getCurrentPosition(
      (pos) => setLocation(Math.round(pos.coords.latitude * 10000) / 10000, Math.round(pos.coords.longitude * 10000) / 10000),
      (err) => setMessage({ kind: 'error', text: `Could not get your location: ${err.message}` }),
    );
  };

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Settings" />
      {message && <Alert kind={message.kind}>{message.text}</Alert>}

      <section className="card space-y-4 p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-semibold">Location</h2>
          <span className="text-sm font-medium text-stone-200">{user?.locationName ?? 'Not set'}</span>
        </div>
        <Help>
          Where to get the weather forecast for. It comes from the National Weather Service, which only covers the United States. Search
          for a city, use your browser's location, or type coordinates. Until this is set, rules that check the weather won't have a forecast
          to work with.
        </Help>
        <form onSubmit={searchPlaces} className="flex gap-2">
          <input className="input" placeholder="US city" value={search} onChange={(e) => setSearch(e.target.value)} minLength={2} required />
          <button className="btn-secondary" disabled={busy}>Search</button>
        </form>
        {results && (
          results.length === 0 ? (
            <p className="text-sm text-stone-400">No results</p>
          ) : (
            <ul className="divide-y divide-edge rounded-lg border border-edge">
              {results.map((p) => (
                <li key={`${p.latitude},${p.longitude}`}>
                  <button className="w-full px-3 py-2 text-left text-sm hover:bg-raised" disabled={busy} onClick={() => { setResults(null); void setLocation(p.latitude, p.longitude); }}>
                    {p.name} <span className="text-xs text-stone-500">({p.latitude.toFixed(2)}, {p.longitude.toFixed(2)})</span>
                  </button>
                </li>
              ))}
            </ul>
          )
        )}
        <div className="flex flex-wrap items-end gap-2">
          <button className="btn-secondary" disabled={busy} onClick={useMyLocation}>📍 Current location</button>
          <input className="input w-28" placeholder="Latitude" value={lat} onChange={(e) => setLat(e.target.value)} aria-label="Latitude" />
          <input className="input w-28" placeholder="Longitude" value={lon} onChange={(e) => setLon(e.target.value)} aria-label="Longitude" />
          <button className="btn-secondary" disabled={busy || !lat || !lon || isNaN(Number(lat)) || isNaN(Number(lon))} onClick={() => setLocation(Number(lat), Number(lon))}>
            Save
          </button>
        </div>
        {user?.locationName && (
          <button className="text-sm text-rose-400 hover:underline" disabled={busy} onClick={() => saveSettings({ location: null }, 'Location cleared.')}>
            Clear location
          </button>
        )}
      </section>

      <form
        className="card space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void saveSettings({ displayName, timezone }, 'Profile saved.');
        }}
      >
        <h2 className="font-semibold">Profile</h2>
        <div>
          <label className="label" htmlFor="dn">Name</label>
          <input id="dn" className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={80} />
          <Help className="mt-1 text-xs text-stone-500">Shown in the top bar. Leave blank to show your email.</Help>
        </div>
        <div>
          <label className="label" htmlFor="tz">Time zone</label>
          <select id="tz" className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
            {(ZONES.includes(timezone) ? ZONES : [timezone, ...ZONES]).map((z) => <option key={z}>{z}</option>)}
          </select>
          <Help className="mt-1 text-xs text-stone-500">
            Decides when your day starts: a new outfit is suggested after midnight here, and weekday rules and day tags follow this calendar.
          </Help>
        </div>
        <button className="btn-primary" disabled={busy}>Save profile</button>
      </form>
    </div>
  );
}
