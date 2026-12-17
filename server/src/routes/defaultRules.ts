import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.js';
import { stableStringify } from '../lib/json.js';
import { badRequest, idParam, notFound } from '../lib/http.js';
import { uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { BLANK_RULE_GRAPH } from '../rules/starters.js';
import type { RuleGraph } from '../rules/types.js';
import { graphSchema, validateGraph } from '../rules/validate.js';
import { descriptionSchema, runRuleTest, testBodySchema, toRuleDto, type RuleRow } from './rules.js';

/**
 * The rules every new account starts with (admin only; mounted under /api/admin).
 * Editing them does not change existing users' rules.
 */
export const defaultRulesRouter = Router();

/** A new account has no tags yet, so default rules can't point at a tag. */
const NO_TAGS = { tagIds: new Set<number>() };

function parseGraph(input: unknown): RuleGraph {
  const graph = graphSchema.parse(input);
  const errors = validateGraph(graph, NO_TAGS);
  if (errors.length) throw badRequest('This rule has problems', errors);
  return graph;
}

async function getDefaultRule(id: number): Promise<RuleRow> {
  const { rows } = await query<RuleRow>('SELECT * FROM default_rules WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('Rule');
  return rows[0];
}

const listAll = async () => (await query<RuleRow>('SELECT * FROM default_rules ORDER BY priority, id')).rows;

defaultRulesRouter.get('/', async (_req, res) => {
  res.json({ rules: (await listAll()).map(toRuleDto) });
});

defaultRulesRouter.post('/', async (req, res) => {
  const body = z
    .object({ name: z.string().trim().min(1).max(100), description: descriptionSchema.optional(), graph: z.unknown().optional() })
    .parse(req.body);
  const graph = body.graph === undefined ? BLANK_RULE_GRAPH : parseGraph(body.graph);
  const { rows } = await query<RuleRow>(
    `INSERT INTO default_rules (name, description, priority, graph)
     VALUES ($1, $2, (SELECT COALESCE(max(priority) + 1, 0) FROM default_rules), $3)
     RETURNING *`,
    [body.name, body.description ?? '', JSON.stringify(graph)],
  );
  audit(req, 'admin.default_rule_create', { entityType: 'default_rule', entityId: rows[0]!.id, details: { name: body.name } });
  res.status(201).json({ rule: toRuleDto(rows[0]!) });
});

defaultRulesRouter.put('/order', async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.number().int().positive()).max(500) }).parse(req.body);
  await withTransaction(async (client) => {
    for (const [priority, id] of ids.entries()) {
      await client.query('UPDATE default_rules SET priority = $1 WHERE id = $2', [priority, id]);
    }
  });
  const rows = await listAll();
  audit(req, 'admin.default_rule_reorder', { details: { order: rows.map((r) => ({ id: r.id, name: r.name })) } });
  res.json({ rules: rows.map(toRuleDto) });
});

/** Tries a default rule on the admin's own wardrobe, alongside the other enabled default rules. */
defaultRulesRouter.post('/test', async (req, res) => {
  const body = testBodySchema.parse(req.body);
  const graph = parseGraph(body.graph);
  // A new account has no tags, so no day tags apply.
  const { date, ...result } = await runRuleTest(uid(req), graph, { ...body, dayTagIds: [] }, async (thisRule) => {
    const { rows } = await query<RuleRow>('SELECT * FROM default_rules WHERE enabled OR id = $1 ORDER BY priority, id', [body.ruleId ?? 0]);
    const list = rows.filter((r) => r.id !== body.ruleId).map((r) => ({ id: r.id, name: r.name, graph: r.graph }));
    const at = body.ruleId ? rows.findIndex((r) => r.id === body.ruleId) : 0;
    list.splice(Math.max(at, 0), 0, thisRule);
    return list;
  });
  audit(req, 'admin.default_rule_test', { entityType: 'default_rule', entityId: body.ruleId, details: { date, weather: body.weather } });
  res.json(result);
});

defaultRulesRouter.get('/:id', async (req, res) => {
  res.json({ rule: toRuleDto(await getDefaultRule(idParam(req.params.id))) });
});

defaultRulesRouter.put('/:id', async (req, res) => {
  const rule = await getDefaultRule(idParam(req.params.id));
  const body = z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      description: descriptionSchema.optional(),
      enabled: z.boolean().optional(),
      graph: z.unknown().optional(),
    })
    .parse(req.body);
  const graph = body.graph === undefined ? rule.graph : parseGraph(body.graph);
  const { rows } = await query<RuleRow>(
    'UPDATE default_rules SET name = $1, enabled = $2, graph = $3, description = $4, updated_at = now() WHERE id = $5 RETURNING *',
    [body.name ?? rule.name, body.enabled ?? rule.enabled, JSON.stringify(graph), body.description ?? rule.description, rule.id],
  );
  const changes: Record<string, unknown> = {};
  if (body.name !== undefined && body.name !== rule.name) changes.name = { from: rule.name, to: body.name };
  if (body.description !== undefined && body.description !== rule.description) changes.description = true;
  if (body.enabled !== undefined && body.enabled !== rule.enabled) changes.enabled = { from: rule.enabled, to: body.enabled };
  if (body.graph !== undefined && stableStringify(graph) !== stableStringify(rule.graph)) changes.graph = true;
  audit(req, 'admin.default_rule_update', { entityType: 'default_rule', entityId: rule.id, details: { name: rows[0]!.name, changes } });
  res.json({ rule: toRuleDto(rows[0]!) });
});

defaultRulesRouter.delete('/:id', async (req, res) => {
  const rule = await getDefaultRule(idParam(req.params.id));
  await query('DELETE FROM default_rules WHERE id = $1', [rule.id]);
  audit(req, 'admin.default_rule_delete', { entityType: 'default_rule', entityId: rule.id, details: { name: rule.name } });
  res.status(204).end();
});
