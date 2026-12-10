import { query, withTransaction, type Queryable } from '../db/pool.js';
import { addDays, todayIn } from '../lib/dates.js';
import { ITEM_TYPES, type RuleGraph } from '../rules/types.js';
import { dayTagsForRange } from './dayTags.js';
import { ITEM_COLUMNS, listItems, toEngineItem, toItemDto, type ItemRow } from './items.js';
import { dayRng, planDay, predictDays, type DayPlan, type FixedDay, type PlannerRule } from './planner.js';
import { getUser, type UserRow } from './users.js';
import { getForecastSafe, type WeatherResult } from './weather.js';
import type { Rng } from '../lib/rng.js';

/** How many days ahead the calendar predicts (NWS hourly covers about 7). */
export const PREDICTION_DAYS = 7;

interface OutfitRow {
  id: number;
  date: string;
  worn: boolean;
  is_override: boolean;
  warnings: string[];
}

export async function loadRules(userId: number): Promise<PlannerRule[]> {
  const { rows } = await query<{ id: number; name: string; graph: RuleGraph }>(
    'SELECT id, name, graph FROM rules WHERE user_id = $1 AND enabled ORDER BY priority, id',
    [userId],
  );
  return rows;
}

/** Saved outfits (with their items) for a date range, keyed by date. */
export async function getSavedOutfits(userId: number, from: string, to: string) {
  const { rows: outfits } = await query<OutfitRow>(
    'SELECT id, date, worn, is_override, warnings FROM outfits WHERE user_id = $1 AND date BETWEEN $2 AND $3 ORDER BY date',
    [userId, from, to],
  );
  if (outfits.length === 0) return [];
  const { rows: items } = await query<ItemRow & { outfit_id: number; reason: string }>(
    `SELECT ${ITEM_COLUMNS}, oi.outfit_id, oi.reason
       FROM outfit_items oi JOIN items i ON i.id = oi.item_id
      WHERE oi.outfit_id = ANY($1)`,
    [outfits.map((o) => o.id)],
  );
  const order: readonly string[] = ITEM_TYPES;
  return outfits.map((o) => ({
    id: o.id,
    date: o.date,
    worn: o.worn,
    isOverride: o.is_override,
    warnings: o.warnings,
    items: items
      .filter((i) => i.outfit_id === o.id)
      .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
      .map((i) => ({ ...toItemDto(i), reason: i.reason })),
  }));
}
export type OutfitDto = Awaited<ReturnType<typeof getSavedOutfits>>[number];

export async function getSavedOutfit(userId: number, date: string): Promise<OutfitDto | null> {
  return (await getSavedOutfits(userId, date, date))[0] ?? null;
}

/** Replaces the outfit for a date (and its items). */
export async function saveOutfit(
  db: Queryable,
  userId: number,
  date: string,
  picks: Array<{ itemId: number; reason: string }>,
  opts: { isOverride: boolean; warnings: string[] },
): Promise<void> {
  const { rows } = await db.query<{ id: number }>(
    `INSERT INTO outfits (user_id, date, is_override, warnings) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, date) DO UPDATE SET is_override = EXCLUDED.is_override, warnings = EXCLUDED.warnings
     RETURNING id`,
    [userId, date, opts.isOverride, JSON.stringify(opts.warnings)],
  );
  const outfitId = rows[0]!.id;
  await db.query('DELETE FROM outfit_items WHERE outfit_id = $1', [outfitId]);
  for (const p of picks) {
    await db.query('INSERT INTO outfit_items (outfit_id, item_id, reason) VALUES ($1, $2, $3)', [outfitId, p.itemId, p.reason]);
  }
}

export interface PlanningContext {
  user: UserRow;
  today: string;
  weather: WeatherResult;
}

export async function planningContext(userId: number): Promise<PlanningContext> {
  const user = await getUser(userId);
  const weather = await getForecastSafe(user);
  return { user, today: todayIn(user.timezone), weather };
}

function weatherFor(ctx: PlanningContext, date: string) {
  return ctx.weather.forecast?.days.find((d) => d.date === date) ?? null;
}

/** Runs the engine for a date and saves the result as that day's (unworn) outfit. */
export async function generateOutfit(ctx: PlanningContext, date: string, rng: Rng = dayRng(ctx.user.id, date)): Promise<DayPlan> {
  const [items, rules, dayTags] = await Promise.all([
    listItems(ctx.user.id),
    loadRules(ctx.user.id),
    dayTagsForRange(ctx.user.id, date, date),
  ]);
  const plan = planDay({ date, weather: weatherFor(ctx, date), items: items.map(toEngineItem), rules, dayTagIds: dayTags.get(date), rng });
  const warnings = [...plan.warnings];
  if (ctx.weather.problem) warnings.unshift(ctx.weather.problem);
  else if (ctx.weather.forecast?.stale) warnings.unshift('Using a cached forecast because the weather service is unavailable.');
  await withTransaction((client) =>
    saveOutfit(client, ctx.user.id, date, plan.slots.map((s) => ({ itemId: s.item.id, reason: s.reason })), {
      isOverride: false,
      warnings,
    }),
  );
  return plan;
}

/** Today's outfit, generating and saving one if none exists yet. */
export async function getTodayOutfit(ctx: PlanningContext): Promise<OutfitDto> {
  const existing = await getSavedOutfit(ctx.user.id, ctx.today);
  if (existing) return existing;
  await generateOutfit(ctx, ctx.today);
  return (await getSavedOutfit(ctx.user.id, ctx.today))!;
}

/**
 * Predicts outfits from today through the forecast window without saving anything.
 * Today's saved outfit (if any) is treated as fixed.
 */
export async function predictUpcoming(ctx: PlanningContext, days = PREDICTION_DAYS) {
  const lastDay = addDays(ctx.today, days - 1);
  const [items, rules, todayOutfit, dayTags] = await Promise.all([
    listItems(ctx.user.id),
    loadRules(ctx.user.id),
    getSavedOutfit(ctx.user.id, ctx.today),
    dayTagsForRange(ctx.user.id, ctx.today, lastDay),
  ]);
  const fixed = new Map<string, FixedDay>();
  if (todayOutfit) {
    fixed.set(ctx.today, { itemIds: todayOutfit.items.map((i) => i.id), alreadyCounted: todayOutfit.worn });
  }
  const dates = Array.from({ length: days }, (_, i) => addDays(ctx.today, i));
  const itemRows = new Map(items.map((i) => [i.id, i]));
  const { plans, dueDates } = predictDays({
    userId: ctx.user.id,
    days: dates.map((date) => ({ date, weather: weatherFor(ctx, date), dayTagIds: dayTags.get(date) })),
    items: items.map(toEngineItem),
    rules,
    fixed,
  });
  return {
    predictions: plans.map((p) => ({
      date: p.date,
      weather: p.weather,
      warnings: p.warnings,
      items: p.slots.map((s) => ({ ...toItemDto({ ...itemRows.get(s.item.id)!, wear_count: s.item.wearCount }), reason: s.reason })),
    })),
    dueDates,
    itemRows,
  };
}
