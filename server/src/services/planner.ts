import { pickRandom, seededRng, type Rng } from '../lib/rng.js';
import { evaluateGraph } from '../rules/evaluate.js';
import { ITEM_TYPES, type DayWeather, type EngineItem, type ItemType, type RuleGraph } from '../rules/types.js';
import { applyWear, isClean } from './laundry.js';

export interface PlannerRule {
  id: number;
  name: string;
  graph: RuleGraph;
}

export interface PlannedSlot {
  slot: ItemType;
  item: EngineItem;
  reason: string;
}

export interface DayPlan {
  date: string;
  weather: DayWeather | null;
  slots: PlannedSlot[];
  warnings: string[];
}

/** Slots that always get filled, with a random clean item if no rule fills them. */
export const REQUIRED_SLOTS: ItemType[] = ['shirt', 'pants'];

export function planDay(opts: {
  date: string;
  weather: DayWeather | null;
  items: EngineItem[];
  rules: PlannerRule[];
  dayTagIds?: number[];
  rng: Rng;
  /** Fill empty shirt/pants slots randomly after the rules run (default true). */
  fillRequired?: boolean;
}): DayPlan {
  const { date, weather, rules, rng } = opts;
  const dayTagIds = opts.dayTagIds ?? [];
  const clean = opts.items.filter(isClean);
  const filled = new Map<ItemType, PlannedSlot>();
  const warnings: string[] = [];

  // Rules run in priority order; the first to fill a slot wins.
  for (const rule of rules) {
    try {
      const picks = evaluateGraph(rule.graph, { date, weather, items: clean, dayTagIds, rng, selected: selectedSoFar(filled) });
      for (const { item } of picks) {
        if (!filled.has(item.type) && isClean(item)) {
          filled.set(item.type, { slot: item.type, item, reason: `Rule: ${rule.name}` });
        }
      }
    } catch (err) {
      warnings.push(`Rule "${rule.name}" could not run: ${(err as Error).message}`);
    }
  }

  for (const slot of opts.fillRequired === false ? [] : REQUIRED_SLOTS) {
    if (filled.has(slot)) continue;
    const item = pickRandom(clean.filter((i) => i.type === slot), rng);
    if (item) filled.set(slot, { slot, item, reason: 'Random clean item' });
    else warnings.push(`No clean ${slot === 'pants' ? 'pants' : `${slot}s`} left — time to do laundry!`);
  }

  const slots = ITEM_TYPES.flatMap((t) => (filled.has(t) ? [filled.get(t)!] : []));
  return { date, weather, slots, warnings };
}

/** The outfit so far, as Selected Items sees it. */
function selectedSoFar(filled: Map<ItemType, PlannedSlot>): Partial<Record<ItemType, EngineItem>> {
  return Object.fromEntries([...filled].map(([slot, s]) => [slot, s.item]));
}

/** Deterministic RNG for a user's day so the dashboard and calendar agree. */
export function dayRng(userId: number, date: string): Rng {
  return seededRng('outfit', userId, date);
}

export interface FixedDay {
  /** Item ids of an outfit already saved for this date. */
  itemIds: number[];
  /** True if those wears are already counted in the items' wear counts. */
  alreadyCounted: boolean;
}

/**
 * Simulates the coming days: plans each day, then counts the wear (no washing),
 * so items run out the way they would in real life. Never touches the database.
 */
export function predictDays(opts: {
  userId: number;
  days: Array<{ date: string; weather: DayWeather | null; dayTagIds?: number[] }>;
  items: EngineItem[];
  rules: PlannerRule[];
  fixed?: Map<string, FixedDay>;
}): { plans: DayPlan[]; dueDates: Map<number, string> } {
  const items = new Map(opts.items.map((i) => [i.id, { ...i }]));
  const plans: DayPlan[] = [];
  const dueDates = new Map<number, string>();

  for (const { date, weather, dayTagIds } of opts.days) {
    const fixed = opts.fixed?.get(date);
    let plan: DayPlan;
    if (fixed) {
      const slots = fixed.itemIds.flatMap((id) => {
        const item = items.get(id);
        return item ? [{ slot: item.type, item, reason: 'Saved outfit' }] : [];
      });
      plan = { date, weather, slots, warnings: [] };
    } else {
      plan = planDay({ date, weather, items: [...items.values()], rules: opts.rules, dayTagIds, rng: dayRng(opts.userId, date) });
    }
    plans.push(plan);

    if (fixed?.alreadyCounted) continue;
    for (const { item } of plan.slots) {
      const worn = applyWear(items.get(item.id)!);
      items.set(item.id, worn);
      if (!isClean(worn) && !dueDates.has(worn.id)) dueDates.set(worn.id, date);
    }
  }
  return { plans, dueDates };
}
