import { useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api/client';
import { ITEM_TYPE_LABELS, ITEM_TYPES, type Item, type ItemType, type OutfitItem, type TodayResponse } from '../api/types';
import { useApi } from '../api/useApi';
import ItemThumb from '../components/ItemThumb';
import { Alert, Help, Modal, PageHeader, Spinner, WarmthDots } from '../components/ui';
import { weatherEmoji } from '../components/WeatherSummary';
import { formatDate } from '../lib';

export default function DashboardPage() {
  const { data, setData, error, loading } = useApi<TodayResponse>('/outfits/today');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [overriding, setOverriding] = useState(false);

  const act = async (fn: () => Promise<TodayResponse>) => {
    setBusy(true);
    setActionError(null);
    try {
      setData(await fn());
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Spinner className="mt-16" />;
  if (error || !data) return <Alert>{error ?? 'Could not load today’s outfit.'}</Alert>;

  const { outfit, weather } = data;
  const bySlot = new Map(outfit.items.map((i) => [i.type, i]));

  return (
    <div>
      <PageHeader
        title="Today"
        subtitle={formatDate(data.date)}
        help={
          <>
            Your enabled <Link to="/rules" className="text-accent-fg hover:underline">rules</Link> run in order and the first one to pick an item
            for a slot gets it. A shirt and pants are always filled, with a random clean item if no rule chose one. The suggestion is saved, so it
            stays the same all day unless you ask for a new one. When you get dressed, press <span className="text-stone-200">I wore this</span>{' '}
            to count a wear on each item.
          </>
        }
        actions={
          <>
            <button className="btn-secondary" disabled={busy || outfit.worn} onClick={() => act(() => api('/outfits/today/regenerate', { method: 'POST' }))}>
              ↻ New suggestion
            </button>
            <button className="btn-secondary" disabled={busy || outfit.worn} onClick={() => setOverriding(true)}>
              ✎ Choose myself
            </button>
            {outfit.worn ? (
              <button className="btn-secondary" disabled={busy} onClick={() => act(() => api('/outfits/today/worn', { method: 'DELETE' }))}>
                Undo worn
              </button>
            ) : (
              <button className="btn-primary" disabled={busy || outfit.items.length === 0} onClick={() => act(() => api('/outfits/today/worn', { method: 'POST' }))}>
                ✓ I wore this
              </button>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <section className="space-y-4">
          {actionError && <Alert>{actionError}</Alert>}
          {outfit.warnings.map((w) => (
            <Alert key={w} kind="warning">{w}</Alert>
          ))}
          {outfit.worn && (
            <Alert kind="success">
              Worn
              <Help className="text-emerald-200/80">
                Each item's wear count went up by one. Items that reach their wear limit move to{' '}
                <Link to="/laundry" className="underline">Laundry</Link> and are left out of suggestions until washed. Undo if you marked this by
                mistake.
              </Help>
            </Alert>
          )}
          {outfit.items.length === 0 ? (
            <div className="card p-8 text-center">
              <p className="font-medium">No outfit</p>
              <Help className="mx-auto mt-1">
                Nothing clean could be picked. Add clothes to your wardrobe, or mark worn items as washed in Laundry.
              </Help>
              <div className="mt-2 flex justify-center gap-4 text-sm">
                <Link to="/wardrobe" className="text-accent-fg hover:underline">Wardrobe →</Link>
                <Link to="/laundry" className="text-accent-fg hover:underline">Laundry →</Link>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                {ITEM_TYPES.map((slot) => (
                  <SlotCard key={slot} slot={slot} item={bySlot.get(slot)} />
                ))}
              </div>
              <Help>
                The tag under each item says why it's there: the rule that picked it, a random fill-in, or your own choice. Hoodies, jackets and
                coats only appear when a rule adds them, so an empty one of those slots just means no rule asked for it today.
              </Help>
            </>
          )}
        </section>

        <aside className="card h-fit p-5">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-stone-400">Weather</h2>
          {weather.day ? (
            <div>
              <div className="flex items-center gap-3">
                <span className="text-5xl">{weatherEmoji(weather.day)}</span>
                <div>
                  <p className="text-3xl font-bold">{weather.day.high}°<span className="text-lg font-medium text-stone-500"> / {weather.day.low}°F</span></p>
                  <p className="text-sm text-stone-300">{weather.day.summary}</p>
                </div>
              </div>
              <p className="mt-3 text-sm text-stone-300">💧 {weather.day.precipChance ?? 0}%</p>
              {data.locationName && <p className="mt-1 text-xs text-stone-500">📍 {data.locationName}</p>}
              {weather.stale && (
                <>
                  <p className="mt-2 text-xs text-amber-300">Cached forecast</p>
                  <Help className="text-xs text-amber-300/80">The weather service couldn't be reached, so this is the last one received.</Help>
                </>
              )}
              <Help className="mt-3 border-t border-edge pt-3 text-xs">
                From the National Weather Service. The forecast doesn't change your outfit by itself: rules read it with the Weather node, for
                example to add a jacket when rain is likely.
              </Help>
            </div>
          ) : (
            <p className="text-sm text-stone-400">
              {weather.problem ?? 'No forecast'}{' '}
              {!data.locationName && <Link to="/settings" className="text-accent-fg hover:underline">Set location</Link>}
            </p>
          )}
          {!weather.day && (
            <Help className="mt-2 text-xs">Without a forecast, rules that check the weather have nothing to compare against and may not pick anything.</Help>
          )}
        </aside>
      </div>

      {overriding && (
        <OverrideModal
          current={outfit.items}
          onClose={() => setOverriding(false)}
          onSave={(itemIds) =>
            act(async () => {
              const r = await api<TodayResponse>('/outfits/today', { method: 'PUT', body: { itemIds } });
              setOverriding(false);
              return r;
            })
          }
        />
      )}
    </div>
  );
}

function SlotCard({ slot, item }: { slot: ItemType; item?: OutfitItem }) {
  if (!item) {
    return (
      <div className="flex min-h-36 items-center justify-center rounded-2xl border-2 border-dashed border-edge p-4 text-sm text-stone-500">
        No {ITEM_TYPE_LABELS[slot].toLowerCase()}
      </div>
    );
  }
  return (
    <div className="card flex gap-4 p-4">
      <div className="h-28 w-28 shrink-0">
        <ItemThumb item={item} size="lg" />
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">{ITEM_TYPE_LABELS[slot]}</p>
        <p className="truncate text-lg font-semibold">{item.name}</p>
        <div className="mt-1 flex items-center gap-2 text-xs text-stone-400">
          <WarmthDots warmth={item.warmth} />
          <span>
            {item.wearsLeft}/{item.wearLimit} wears left
          </span>
        </div>
        <p className="mt-2 inline-block rounded-full bg-accent/25 px-2 py-0.5 text-xs text-accent-fg">{item.reason}</p>
      </div>
    </div>
  );
}

function OverrideModal({ current, onClose, onSave }: { current: OutfitItem[]; onClose: () => void; onSave: (ids: number[]) => void }) {
  const { data, loading } = useApi<{ items: Item[] }>('/items');
  const [selected, setSelected] = useState<Partial<Record<ItemType, number>>>(
    Object.fromEntries(current.map((i) => [i.type, i.id])),
  );

  return (
    <Modal title="Choose outfit" onClose={onClose} wide>
      {loading || !data ? (
        <Spinner />
      ) : (
        <div className="space-y-5">
          <Help>
            Pick at most one item for each slot, or None. Faded items marked 🧺 have reached their wear limit; you can still choose them, and
            you'll get a reminder that they're due for a wash. Your choice replaces today's suggestion.
          </Help>
          {ITEM_TYPES.map((slot) => {
            const options = data.items.filter((i) => i.type === slot).sort((a, b) => Number(b.clean) - Number(a.clean));
            return (
              <div key={slot}>
                <p className="label">{ITEM_TYPE_LABELS[slot]}</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  <button
                    className={`flex h-24 w-20 shrink-0 items-center justify-center rounded-lg border-2 text-xs ${
                      selected[slot] === undefined ? 'border-accent bg-accent/25' : 'border-edge'
                    }`}
                    onClick={() => setSelected({ ...selected, [slot]: undefined })}
                  >
                    None
                  </button>
                  {options.map((item) => (
                    <button
                      key={item.id}
                      title={item.clean ? item.name : `${item.name} (needs washing)`}
                      className={`relative flex w-20 shrink-0 flex-col items-center gap-1 rounded-lg border-2 p-1 ${
                        selected[slot] === item.id ? 'border-accent bg-accent/25' : 'border-edge'
                      } ${item.clean ? '' : 'opacity-50'}`}
                      onClick={() => setSelected({ ...selected, [slot]: item.id })}
                    >
                      <ItemThumb item={item} size="sm" />
                      <span className="w-full truncate text-xs">{item.name}</span>
                      {!item.clean && <span className="absolute right-1 top-1 text-xs">🧺</span>}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          <div className="flex justify-end gap-2">
            <button className="btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn-primary" onClick={() => onSave(Object.values(selected).filter((v): v is number => v !== undefined))}>
              Save outfit
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
