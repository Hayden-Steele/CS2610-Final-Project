import { describe, expect, it } from 'vitest';
import { summarizeHourly } from './weather.js';

const hour = (startTime: string, temperature: number, precip: number | null, isDaytime = true, shortForecast = 'Sunny') => ({
  startTime, temperature, temperatureUnit: 'F', isDaytime, shortForecast, probabilityOfPrecipitation: { value: precip },
});

describe('summarizeHourly', () => {
  it('rolls hours into local days with high, low, precip and summary', () => {
    const days = summarizeHourly([
      hour('2026-12-09T05:00:00-07:00', 20, 0, false, 'Clear'),
      hour('2026-12-09T12:00:00-07:00', 38, 10, true, 'Snow'),
      hour('2026-12-09T15:00:00-07:00', 41, 60, true, 'Snow'),
      hour('2026-12-09T16:00:00-07:00', 40, null, true, 'Cloudy'),
      hour('2026-12-10T12:00:00-07:00', 50, 0),
    ]);
    expect(days).toEqual([
      { date: '2026-12-09', high: 41, low: 20, precipChance: 60, summary: 'Snow' },
      { date: '2026-12-10', high: 50, low: 50, precipChance: 0, summary: 'Sunny' },
    ]);
  });
});
