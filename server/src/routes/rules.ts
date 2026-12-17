import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { DATE_RE } from '../lib/dates.js';
import { stableStringify } from '../lib/json.js';
import { seededRng } from '../lib/rng.js';
import { badRequest, idParam, notFound } from '../lib/http.js';
import { uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { evaluateGraph } from '../rules/evaluate.js';
import { NODE_TYPES } from '../rules/nodeTypes.js';
import { BLANK_RULE_GRAPH } from '../rules/starters.js';
import type { RuleGraph } from '../rules/types.js';
import { graphSchema, validateGraph } from '../rules/validate.js';
import { dayTagsForRange, userTagIds } from '../services/dayTags.js';
import { listItems, toEngineItem, toItemDto } from '../services/items.js';
import { isClean } from '../services/laundry.js';
import { planningContext, loadRules } from '../services/outfits.js';
import { planDay } from '../services/planner.js';
import { copyDefaultRules } from '../services/rules.js';

export const rulesRouter = Router();

export interface RuleRow {
  id: number;
  name: string;
  description: string;
  priority: number;
  enabled: boolean;
  graph: RuleGraph;
  created_at: Date;
  updated_at: Date;
}

/** A rule's note, shown with it in the rules list. */
export const descriptionSchema = z.string().trim().max(2000);

export const toRuleDto = (r: RuleRow) => ({
  id: r.id,
  name: r.name,
  description: r.description,
  priority: r.priority,
  enabled: r.enabled,
  graph: r.graph,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

async function parseGraph(userId: number, input: unknown): Promise<RuleGraph> {
  const graph = graphSchema.parse(input);
  const errors = validateGraph(graph, await userTagIds(userId));
  if (errors.length) throw badRequest('This rule has problems', errors);
  return graph;
}

async function getOwnedRule(userId: number, id: number): Promise<RuleRow> {
  const { rows } = await query<RuleRow>('SELECT * FROM rules WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!rows[0]) throw notFound('Rule');
  return rows[0];
}

rulesRouter.get('/node-types', (_req, res) => {
  res.json({ nodeTypes: NODE_TYPES });
});

rulesRouter.get('/', async (req, res) => {
  const { rows } = await query<RuleRow>('SELECT * FROM rules WHERE user_id = $1 ORDER BY priority, id', [uid(req)]);
  res.json({ rules: rows.map(toRuleDto) });
});

rulesRouter.post('/', async (req, res) => {
  const body = z
    .object({ name: z.string().trim().min(1).max(100), description: descriptionSchema.optional(), graph: z.unknown().optional() })
    .parse(req.body);
  const graph = body.graph === undefined ? BLANK_RULE_GRAPH : await parseGraph(uid(req), body.graph);
  const { rows } = await query<RuleRow>(
    `INSERT INTO rules (user_id, name, description, priority, graph)
     VALUES ($1, $2, $3, (SELECT COALESCE(max(priority) + 1, 0) FROM rules WHERE user_id = $1), $4)
     RETURNING *`,
    [uid(req), body.name, body.description ?? '', JSON.stringify(graph)],
  );
  audit(req, 'rule.create', { entityType: 'rule', entityId: rows[0]!.id, details: { name: body.name, nodes: graph.nodes.length } });
  res.status(201).json({ rule: toRuleDto(rows[0]!) });
});

/** Sets priorities from an ordered list of rule ids (first = highest priority). */
rulesRouter.put('/order', async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.number().int().positive()).max(500) }).parse(req.body);
  const userId = uid(req);
  await withTransaction(async (client) => {
    for (const [priority, id] of ids.entries()) {
      await client.query('UPDATE rules SET priority = $1 WHERE id = $2 AND user_id = $3', [priority, id, userId]);
    }
  });
  const { rows } = await query<RuleRow>('SELECT * FROM rules WHERE user_id = $1 ORDER BY priority, id', [userId]);
  audit(req, 'rule.reorder', { details: { order: rows.map((r) => ({ id: r.id, name: r.name })) } });
  res.json({ rules: rows.map(toRuleDto) });
});

/** Deletes all of the user's rules and replaces them with copies of the current default rules. */
rulesRouter.post('/reset', async (req, res) => {
  const userId = uid(req);
  const deleted = await withTransaction(async (client) => {
    const { rows } = await client.query<{ id: number; name: string }>('DELETE FROM rules WHERE user_id = $1 RETURNING id, name', [userId]);
    await copyDefaultRules(client, userId);
    return rows;
  });
  const { rows } = await query<RuleRow>('SELECT * FROM rules WHERE user_id = $1 ORDER BY priority, id', [userId]);
  audit(req, 'rule.reset', { details: { deleted: deleted.map((r) => r.name), added: rows.map((r) => r.name) } });
  res.json({ rules: rows.map(toRuleDto) });
});

export const testBodySchema = z.object({
  graph: z.unknown(),
  ruleId: z.number().int().positive().optional(),
  date: z.string().regex(DATE_RE).optional(),
  /** Day tags to test with; defaults to the tags scheduled on `date`. */
  dayTagIds: z.array(z.number().int().positive()).max(100).optional(),
  weather: z.object({
    high: z.number().finite().nullable(),
    low: z.number().finite().nullable(),
    precipChance: z.number().min(0).max(100).nullable(),
  }),
});

type PlannerRules = Awaited<ReturnType<typeof loadRules>>;

/**
 * Runs a rule graph (saved or not) against sample weather and the user's wardrobe without saving anything.
 * `rules` is every enabled rule in priority order, with the rule under test already in its place.
 * Returns what the rule alone picks, and the full outfit with all of `rules`.
 */
export async function runRuleTest(
  userId: number,
  graph: RuleGraph,
  body: z.infer<typeof testBodySchema>,
  rules: (thisRule: PlannerRules[number]) => Promise<PlannerRules>,
) {
  const ctx = await planningContext(userId);
  const date = body.date ?? ctx.today;
  const weather = { date, ...body.weather, summary: 'Sample weather' };
  const itemRows = await listItems(ctx.user.id);
  const rows = new Map(itemRows.map((r) => [r.id, r]));
  const items = itemRows.map(toEngineItem);
  const clean = items.filter(isClean);
  const dayTagIds = body.dayTagIds ?? (await dayTagsForRange(ctx.user.id, date, date)).get(date) ?? [];

  const thisRule = { id: body.ruleId ?? 0, name: 'This rule', graph };
  const ruleList = await rules(thisRule);

  // "This rule" sees what higher-priority rules selected, and draws the same random
  // numbers they leave it, so its result matches its part of the full outfit.
  const seed = Math.random();
  const rng = seededRng('test', seed);
  const before = planDay({ date, weather, items, rules: ruleList.slice(0, ruleList.indexOf(thisRule)), dayTagIds, rng, fillRequired: false });
  const selected = Object.fromEntries(before.slots.map((s) => [s.slot, s.item]));
  const picks = evaluateGraph(graph, { date, weather, items: clean, dayTagIds, rng, selected });

  const plan = planDay({ date, weather, items, rules: ruleList, dayTagIds, rng: seededRng('test', seed) });

  return {
    date,
    dayTagIds,
    picks: picks.map((p) => ({ nodeId: p.nodeId, item: toItemDto(rows.get(p.item.id)!) })),
    outfit: {
      warnings: plan.warnings,
      items: plan.slots.map((s) => ({ ...toItemDto(rows.get(s.item.id)!), reason: s.reason })),
    },
  };
}

/** Tries a rule against sample weather, alongside the user's other enabled rules. */
rulesRouter.post('/test', async (req, res) => {
  const body = testBodySchema.parse(req.body);
  const userId = uid(req);
  const graph = await parseGraph(userId, body.graph);
  const { date, ...result } = await runRuleTest(userId, graph, body, async (thisRule) => {
    // Every enabled rule, using this unsaved graph in place of its saved copy.
    const rules = (await loadRules(userId)).filter((r) => r.id !== body.ruleId);
    return body.ruleId ? withPriority(userId, body.ruleId, rules, thisRule) : [thisRule, ...rules];
  });
  audit(req, 'rule.test', {
    entityType: 'rule',
    entityId: body.ruleId,
    details: { date, weather: body.weather, dayTagIds: result.dayTagIds, picks: result.picks.map((p) => p.item.name) },
  });
  res.json(result);
});

/** Inserts the rule under test at its saved priority among the enabled rules. */
async function withPriority(userId: number, ruleId: number, others: PlannerRules, rule: PlannerRules[number]) {
  const { rows } = await query<{ id: number; priority: number }>('SELECT id, priority FROM rules WHERE user_id = $1', [userId]);
  const priority = new Map(rows.map((r) => [r.id, r.priority]));
  const mine = priority.get(ruleId) ?? -1;
  const idx = others.findIndex((r) => (priority.get(r.id) ?? 0) > mine);
  const list = [...others];
  list.splice(idx === -1 ? list.length : idx, 0, rule);
  return list;
}

rulesRouter.get('/:id', async (req, res) => {
  res.json({ rule: toRuleDto(await getOwnedRule(uid(req), idParam(req.params.id))) });
});

rulesRouter.put('/:id', async (req, res) => {
  const userId = uid(req);
  const rule = await getOwnedRule(userId, idParam(req.params.id));
  const body = z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      description: descriptionSchema.optional(),
      enabled: z.boolean().optional(),
      graph: z.unknown().optional(),
    })
    .parse(req.body);
  const graph = body.graph === undefined ? rule.graph : await parseGraph(uid(req), body.graph);
  const { rows } = await query<RuleRow>(
    `UPDATE rules SET name = $1, enabled = $2, graph = $3, description = $4, updated_at = now()
      WHERE id = $5 AND user_id = $6 RETURNING *`,
    [body.name ?? rule.name, body.enabled ?? rule.enabled, JSON.stringify(graph), body.description ?? rule.description, rule.id, userId],
  );
  const changes: Record<string, unknown> = {};
  if (body.name !== undefined && body.name !== rule.name) changes.name = { from: rule.name, to: body.name };
  if (body.description !== undefined && body.description !== rule.description) changes.description = true;
  if (body.enabled !== undefined && body.enabled !== rule.enabled) changes.enabled = { from: rule.enabled, to: body.enabled };
  if (body.graph !== undefined && stableStringify(graph) !== stableStringify(rule.graph)) {
    changes.graph = {
      nodes: { from: rule.graph.nodes.length, to: graph.nodes.length },
      wires: { from: rule.graph.edges.length, to: graph.edges.length },
    };
  }
  audit(req, 'rule.update', { entityType: 'rule', entityId: rule.id, details: { name: rows[0]!.name, changes } });
  res.json({ rule: toRuleDto(rows[0]!) });
});

rulesRouter.delete('/:id', async (req, res) => {
  const rule = await getOwnedRule(uid(req), idParam(req.params.id));
  await query('DELETE FROM rules WHERE id = $1', [rule.id]);
  audit(req, 'rule.delete', { entityType: 'rule', entityId: rule.id, details: { name: rule.name } });
  res.status(204).end();
});
