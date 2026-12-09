import { query } from '../db/pool.js';
import { addDays, dayOfWeek } from '../lib/dates.js';

export interface DayTagSchedule {
  id: number;
  weekdays: number[];
}

export interface DayTagOverride {
  tagId: number;
  date: string;
  applied: boolean;
}

/**
 * Which day tags apply on each date: the weekly schedule, plus dates where a
 * tag was added, minus dates where it was removed.
 */
export function resolveDayTags(dates: string[], tags: DayTagSchedule[], overrides: DayTagOverride[]): Map<string, number[]> {
  const byKey = new Map(overrides.map((o) => [`${o.tagId}:${o.date}`, o.applied]));
  return new Map(
    dates.map((date) => {
      const dow = dayOfWeek(date);
      const ids = tags.filter((t) => byKey.get(`${t.id}:${date}`) ?? t.weekdays.includes(dow)).map((t) => t.id);
      return [date, ids];
    }),
  );
}

export function dateRange(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  return dates;
}

export async function loadDayTagSchedule(userId: number, from: string, to: string) {
  const [{ rows: tags }, { rows: overrides }] = await Promise.all([
    query<DayTagSchedule>('SELECT id, weekdays FROM day_tags WHERE user_id = $1', [userId]),
    query<DayTagOverride>(
      `SELECT d.tag_id AS "tagId", d.date, d.applied
         FROM day_tag_dates d JOIN day_tags t ON t.id = d.tag_id
        WHERE t.user_id = $1 AND d.date BETWEEN $2 AND $3`,
      [userId, from, to],
    ),
  ]);
  return { tags, overrides };
}

/** Day tag ids for every date in [from, to]. */
export async function dayTagsForRange(userId: number, from: string, to: string): Promise<Map<string, number[]>> {
  const { tags, overrides } = await loadDayTagSchedule(userId, from, to);
  return resolveDayTags(dateRange(from, to), tags, overrides);
}

/** The user's tag ids, for validating tag fields in rule graphs. */
export async function userTagIds(userId: number) {
  const [{ rows: items }, { rows: days }] = await Promise.all([
    query<{ id: number }>('SELECT id FROM tags WHERE user_id = $1', [userId]),
    query<{ id: number }>('SELECT id FROM day_tags WHERE user_id = $1', [userId]),
  ]);
  return { itemTags: new Set(items.map((r) => r.id)), dayTags: new Set(days.map((r) => r.id)) };
}
