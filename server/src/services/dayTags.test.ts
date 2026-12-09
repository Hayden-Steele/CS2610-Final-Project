import { describe, expect, it } from 'vitest';
import { dateRange, resolveDayTags } from './dayTags.js';

describe('resolveDayTags', () => {
  // 2026-12-07 is a Monday
  const week = dateRange('2026-12-06', '2026-12-12');
  const work = { id: 1, weekdays: [1, 2, 3, 4, 5] };
  const gym = { id: 2, weekdays: [] };

  it('applies the weekly schedule', () => {
    const days = resolveDayTags(week, [work, gym], []);
    expect(week.map((d) => days.get(d))).toEqual([[], [1], [1], [1], [1], [1], []]);
  });

  it('per-date exceptions add and remove tags', () => {
    const days = resolveDayTags(week, [work, gym], [
      { tagId: 1, date: '2026-12-08', applied: false }, // day off on Tuesday
      { tagId: 1, date: '2026-12-12', applied: true }, // working Saturday
      { tagId: 2, date: '2026-12-08', applied: true }, // gym on Tuesday
    ]);
    expect(days.get('2026-12-08')).toEqual([2]);
    expect(days.get('2026-12-12')).toEqual([1]);
    expect(days.get('2026-12-09')).toEqual([1]);
  });

  it('dateRange is inclusive and crosses months', () => {
    expect(dateRange('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});
