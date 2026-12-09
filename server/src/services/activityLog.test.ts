import { describe, expect, it } from 'vitest';
import { stableStringify } from '../lib/json.js';
import { buildLogWhere, normalizePath, sanitizeDetails } from './activityLog.js';

describe('activity log helpers', () => {
  it('normalizes ids, dates and upload names in paths', () => {
    expect(normalizePath('/api/items/12?x=1')).toBe('/api/items/:id');
    expect(normalizePath('/api/day-tags/3/dates/2026-12-09')).toBe('/api/day-tags/:id/dates/:date');
    expect(normalizePath('/uploads/a5ea54c5-7f70-488a-9a2b-4a6159823866.png')).toBe('/uploads/:file');
  });

  it('redacts secrets and caps size', () => {
    expect(sanitizeDetails({ email: 'a@b.c', password: 'hunter22', nested: { newPassword: 'x', token: 'y' } })).toEqual({
      email: 'a@b.c',
      password: '[redacted]',
      nested: { newPassword: '[redacted]', token: '[redacted]' },
    });
    const big = sanitizeDetails({ text: 'x'.repeat(20_000) })!;
    expect(big.truncated).toBe(true);
  });

  it('builds parameterized filters', () => {
    const { where, params } = buildLogWhere({ userId: 4, action: 'item.', status: '4xx', q: '50%_off', method: 'post' });
    expect(where).toBe(
      "WHERE l.user_id = $1 AND l.action LIKE $2 ESCAPE '\\' AND l.method = $3 AND l.status >= $4 AND l.status < $5 AND (l.path ILIKE $6 OR l.action ILIKE $6 OR l.details::text ILIKE $6)",
    );
    expect(params).toEqual([4, 'item.%', 'POST', 400, 500, '%50\\%\\_off%']);
    expect(buildLogWhere({}).where).toBe('');
  });

  it('stableStringify ignores key order', () => {
    expect(stableStringify({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: 3 } })).toBe(stableStringify({ a: { c: 3, d: [1, { x: 1, y: 2 }] }, b: 1 }));
  });
});
