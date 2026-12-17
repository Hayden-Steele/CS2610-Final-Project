import { useMemo, useState } from 'react';
import type { CalendarResponse, DayWeather, OutfitItem, Tag } from '../api/types';
import { useApi } from '../api/useApi';
import ItemThumb from '../components/ItemThumb';
import { MonthNav, startOfMonth } from '../components/MonthNav';
import { TagChip } from '../components/Tags';
import { Alert, Help, PageHeader, Spinner } from '../components/ui';
import { WeatherLine } from '../components/WeatherSummary';
import { WEEKDAY_SHORT, formatDate, monthGrid, parseDate, toDateString } from '../lib';

interface DayEntry {
  date: string;
  kind: 'worn' | 'saved' | 'prediction';
  items: OutfitItem[];
  warnings: string[];
  weather: DayWeather | null;
}


export default function CalendarPage() {
  const [month, setMonth] = useState(startOfMonth);
  const [selected, setSelected] = useState<string | null>(null);
  const gridDays = useMemo(() => monthGrid(month), [month]);
  const { data, error, loading } = useApi<CalendarResponse>(`/outfits/calendar?from=${gridDays[0]}&to=${gridDays[41]}`);
  const tagsApi = useApi<{ tags: Tag[] }>('/tags');
  const tagMap = useMemo(() => new Map((tagsApi.data?.tags ?? []).map((t) => [t.id, t])), [tagsApi.data]);
  const tagsOn = (date: string) => (data?.dayTags[date] ?? []).map((id) => tagMap.get(id)).filter((t): t is Tag => !!t);

  const entries = useMemo(() => {
    const map = new Map<string, DayEntry>();
    if (!data) return map;
    const weather = new Map(data.weather.map((w) => [w.date, w]));
    for (const p of data.predictions) {
      map.set(p.date, { date: p.date, kind: 'prediction', items: p.items, warnings: p.warnings, weather: p.weather });
    }
    for (const o of data.history) {
      map.set(o.date, { date: o.date, kind: o.worn ? 'worn' : 'saved', items: o.items, warnings: o.warnings, weather: weather.get(o.date) ?? null });
    }
    return map;
  }, [data]);

  const today = data?.today ?? toDateString(new Date());
  const active = selected ?? today;
  const activeEntry = entries.get(active);

  return (
    <div>
      <PageHeader
        title="Calendar"
        help={
          <>
            Past days show what you wore. Today and the next 6 days are predictions: the planner runs your rules on each day's forecast and
            day tags, and counts the wears as it goes without washing anything, so ⚠️ marks a day you'd run out of clean clothes. Predictions
            aren't saved, and shift when the forecast, your rules or your wardrobe change.
          </>
        }
        actions={<MonthNav month={month} onChange={(m) => { setMonth(m); setSelected(null); }} />}
      />
      {error && <Alert>{error}</Alert>}
      {data?.weatherProblem && <div className="mb-3"><Alert kind="info">{data.weatherProblem}</Alert></div>}

      <div className="grid gap-6 xl:grid-cols-[1fr_20rem]">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-edge px-4 py-3">
            <h2 className="font-semibold">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
            <div className="flex gap-3 text-xs text-stone-400">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Worn</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-accent" /> Predicted</span>
              <span className="flex items-center gap-1" title="An outfit was suggested or chosen, but never marked as worn">
                <span className="h-2 w-2 rounded-full bg-widget" /> Not marked worn
              </span>
            </div>
          </div>
          <div className="grid grid-cols-7 border-b border-edge bg-canvas text-center text-xs font-medium text-stone-400">
            {WEEKDAY_SHORT.map((d) => <div key={d} className="py-2">{d}</div>)}
          </div>
          {loading && !data ? (
            <Spinner />
          ) : (
            <div className="grid grid-cols-7">
              {gridDays.map((date) => {
                const entry = entries.get(date);
                const inMonth = parseDate(date).getMonth() === month.getMonth();
                const isToday = date === today;
                return (
                  <button
                    key={date}
                    onClick={() => setSelected(date)}
                    className={`min-h-24 border-b border-r border-edge p-1.5 text-left align-top transition hover:bg-accent/15 ${
                      inMonth ? '' : 'bg-canvas/50 text-stone-500'
                    } ${active === date ? 'bg-accent/25 ring-2 ring-inset ring-accent' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${isToday ? 'bg-accent font-semibold text-white' : ''}`}>
                        {parseDate(date).getDate()}
                      </span>
                      {entry && (
                        <span className={`h-2 w-2 rounded-full ${entry.kind === 'worn' ? 'bg-emerald-500' : entry.kind === 'prediction' ? 'bg-accent' : 'bg-widget'}`} />
                      )}
                    </div>
                    {entry?.weather && <div className="mt-0.5 hidden sm:block"><WeatherLine day={entry.weather} /></div>}
                    {tagsOn(date).length > 0 && (
                      <div className="mt-0.5 flex flex-wrap gap-0.5">
                        {tagsOn(date).map((t) => <TagChip key={t.id} tag={t} small />)}
                      </div>
                    )}
                    {entry && (
                      <div className={`mt-1 flex flex-wrap gap-0.5 ${entry.kind === 'prediction' ? 'opacity-75' : ''}`}>
                        {entry.items.map((i) => (
                          <span key={i.id} className="h-5 w-5 overflow-hidden rounded" title={i.name}>
                            <ItemThumb item={i} size="lg" />
                          </span>
                        ))}
                        {entry.warnings.some((w) => w.startsWith('No clean')) && <span title="Runs out of clean clothes">⚠️</span>}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <aside className="card h-fit p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            {activeEntry?.kind === 'prediction' ? 'Prediction' : activeEntry?.kind === 'worn' ? 'Worn' : activeEntry ? 'Planned' : ''}
          </p>
          <h2 className="text-lg font-semibold">{formatDate(active)}</h2>
          {activeEntry?.weather && (
            <p className="mt-1 text-sm text-stone-300">
              <WeatherLine day={activeEntry.weather} /> · {activeEntry.weather.summary}
            </p>
          )}
          {tagsOn(active).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">{tagsOn(active).map((t) => <TagChip key={t.id} tag={t} />)}</div>
          )}
          {!activeEntry ? (
            <p className="mt-3 text-sm text-stone-400">
              {active > today ? 'No outfit. Predictions only reach a week ahead, as far as the forecast goes.' : 'No outfit was recorded for this day.'}
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {activeEntry.items.map((i) => (
                <div key={i.id} className="flex items-center gap-3">
                  <ItemThumb item={i} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{i.name}</p>
                    <p className="text-xs text-stone-500">{i.reason}</p>
                  </div>
                </div>
              ))}
              {activeEntry.items.length === 0 && <p className="text-sm text-stone-400">No outfit</p>}
              {activeEntry.warnings.map((w) => <Alert key={w} kind="warning">{w}</Alert>)}
              {activeEntry.kind === 'prediction' && (
                <Help className="text-xs">A guess, not a plan: the real outfit is picked on the day and can differ if anything changes.</Help>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
