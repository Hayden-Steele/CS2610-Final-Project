import { useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage } from '../api/client';
import type { Tag, TagCalendar, TagDateOverride } from '../api/types';
import { useApi } from '../api/useApi';
import { MonthNav, startOfMonth } from '../components/MonthNav';
import { TagChip, TagEditor } from '../components/Tags';
import { Alert, Help, PageHeader, Spinner } from '../components/ui';
import { WEEKDAY_SHORT, monthGrid, parseDate, toDateString } from '../lib';

type DateState = 'on' | 'off' | 'default';

export default function SchedulePage() {
  const tagsApi = useApi<{ tags: Tag[] }>('/tags');
  const tags = useMemo(() => tagsApi.data?.tags ?? [], [tagsApi.data]);
  const [month, setMonth] = useState(startOfMonth);
  const grid = useMemo(() => monthGrid(month), [month]);
  const calApi = useApi<TagCalendar>(`/tags/calendar?from=${grid[0]}&to=${grid[41]}`);
  const [overrides, setOverrides] = useState<TagDateOverride[]>([]);
  const [brush, setBrush] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const painting = useRef<{ add: boolean } | null>(null);
  const today = toDateString(new Date());

  useEffect(() => setOverrides(calApi.data?.overrides ?? []), [calApi.data]);
  useEffect(() => {
    if (brush === null || !tags.some((t) => t.id === brush)) setBrush(tags[0]?.id ?? null);
  }, [tags, brush]);

  const overrideFor = (tagId: number, date: string) => overrides.find((o) => o.tagId === tagId && o.date === date);
  const isOn = (tag: Tag, date: string) => overrideFor(tag.id, date)?.applied ?? tag.weekdays.includes(parseDate(date).getDay());

  const reloadAll = () => {
    void tagsApi.reload();
    void calApi.reload();
  };

  const setWeekdays = async (tag: Tag, weekdays: number[]) => {
    setError(null);
    try {
      await api(`/tags/${tag.id}`, { method: 'PUT', body: { weekdays } });
      reloadAll();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  /** Turns the brush tag on or off for a date, storing an exception only when it differs from the weekly schedule. */
  const paint = async (date: string, add: boolean) => {
    const tag = tags.find((t) => t.id === brush);
    if (!tag || isOn(tag, date) === add) return;
    const weekly = tag.weekdays.includes(parseDate(date).getDay());
    const state: DateState = add === weekly ? 'default' : add ? 'on' : 'off';
    setOverrides((os) => [
      ...os.filter((o) => !(o.tagId === tag.id && o.date === date)),
      ...(state === 'default' ? [] : [{ tagId: tag.id, date, applied: state === 'on' }]),
    ]);
    try {
      await api(`/tags/${tag.id}/dates/${date}`, { method: 'PUT', body: { state } });
    } catch (err) {
      setError(errorMessage(err));
      void calApi.reload();
    }
  };

  useEffect(() => {
    const stop = () => (painting.current = null);
    window.addEventListener('mouseup', stop);
    return () => window.removeEventListener('mouseup', stop);
  }, []);

  const brushTag = tags.find((t) => t.id === brush);

  return (
    <div>
      <PageHeader
        title="Schedule"
        actions={<MonthNav month={month} onChange={setMonth} />}
        help={
          <>
            Tag your days with what's going on, like Work, Gym or Church, so rules can dress you for it with the Day Has Tag and Day Tags
            nodes. These are the same tags you put on clothes, which lets a rule match Work shirts to Work days.
          </>
        }
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      <div className="grid gap-6 xl:grid-cols-[22rem_1fr]">
        <section className="card h-fit p-4">
          <h2 className="font-semibold">Tags</h2>
          <Help className="mb-3 text-xs">
            The letters are the days of the week, Sunday first. Click them to make a tag repeat every week on those days.
          </Help>
          {tagsApi.loading && !tagsApi.data ? (
            <Spinner />
          ) : (
            <TagEditor
              endpoint="/tags"
              tags={tags}
              onChange={reloadAll}
              extra={(tag) => (
                <div className="flex gap-0.5">
                  {WEEKDAY_SHORT.map((label, dow) => {
                    const on = tag.weekdays.includes(dow);
                    return (
                      <button
                        key={dow}
                        title={label}
                        className={`h-6 w-6 rounded text-[11px] font-medium ${on ? 'text-white' : 'bg-raised text-stone-400 hover:bg-widget-hover'}`}
                        style={on ? { backgroundColor: tag.color } : undefined}
                        onClick={() => setWeekdays(tag, on ? tag.weekdays.filter((d) => d !== dow) : [...tag.weekdays, dow])}
                      >
                        {label[0]}
                      </button>
                    );
                  })}
                </div>
              )}
            />
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-edge px-4 py-3">
            <h2 className="mr-2 font-semibold">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
            {tags.map((t) => (
              <TagChip key={t.id} tag={t} active={brush === t.id} onClick={() => setBrush(t.id)} />
            ))}
          </div>
          <Help className="border-b border-edge px-4 py-2 text-xs">
            {brushTag ? (
              <>
                Pick a tag above, then click a day, or drag across several, to add or remove <b className="text-stone-200">{brushTag.name}</b>{' '}
                on just those dates. A crossed-out tag was removed from a day it normally repeats on.
              </>
            ) : (
              'Create a tag on the left to start scheduling.'
            )}
          </Help>
          <div className="grid grid-cols-7 border-b border-edge bg-canvas text-center text-xs font-medium text-stone-400">
            {WEEKDAY_SHORT.map((d) => <div key={d} className="py-2">{d}</div>)}
          </div>
          <div className="grid select-none grid-cols-7">
            {grid.map((date) => {
              const inMonth = parseDate(date).getMonth() === month.getMonth();
              return (
                <div
                  key={date}
                  role="button"
                  onMouseDown={(e) => {
                    if (e.button !== 0 || !brushTag) return;
                    const add = !isOn(brushTag, date);
                    painting.current = { add };
                    void paint(date, add);
                  }}
                  onMouseEnter={() => painting.current && void paint(date, painting.current.add)}
                  className={`min-h-20 cursor-pointer border-b border-r border-edge p-1.5 hover:bg-raised ${inMonth ? '' : 'bg-canvas/50 text-stone-500'}`}
                >
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${date === today ? 'bg-accent font-semibold text-white' : ''}`}>
                    {parseDate(date).getDate()}
                  </span>
                  <div className="mt-1 flex flex-wrap gap-0.5">
                    {tags.map((t) => {
                      const o = overrideFor(t.id, date);
                      if (isOn(t, date)) return <TagChip key={t.id} tag={t} small />;
                      if (o && !o.applied) return <span key={t.id} className="text-[10px] text-stone-500 line-through">{t.name}</span>;
                      return null;
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
