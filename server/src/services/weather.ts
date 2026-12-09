import { config } from '../config.js';
import { query } from '../db/pool.js';
import { HttpError } from '../lib/http.js';
import type { DayWeather } from '../rules/types.js';
import { logEvent } from './activityLog.js';

const NWS = 'https://api.weather.gov';
const CACHE_TTL_MS = 60 * 60 * 1000;

export interface Forecast {
  days: DayWeather[];
  fetchedAt: string;
  /** True when the NWS API failed and this is an older cached copy. */
  stale: boolean;
}

export interface Location {
  latitude: number;
  longitude: number;
}

interface HourlyPeriod {
  startTime: string;
  temperature: number;
  temperatureUnit: string;
  isDaytime: boolean;
  shortForecast: string;
  probabilityOfPrecipitation?: { value: number | null } | null;
}

async function nwsGet<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': config.nwsUserAgent, Accept: 'application/geo+json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const err = new HttpError(res.status === 404 ? 400 : 502, `Weather service returned ${res.status}`);
    throw err;
  }
  return (await res.json()) as T;
}

function round4(n: number) {
  return Math.round(n * 10_000) / 10_000;
}

export function locationKey(loc: Location) {
  return `${round4(loc.latitude)},${round4(loc.longitude)}`;
}

interface PointsResponse {
  properties: {
    forecastHourly: string;
    relativeLocation?: { properties?: { city?: string; state?: string } };
  };
}

/** Looks up a point with NWS. Throws a 400 for places NWS doesn't cover (outside the US). */
export async function lookupPoint(loc: Location): Promise<{ forecastHourlyUrl: string; name: string }> {
  let data: PointsResponse;
  try {
    data = await nwsGet<PointsResponse>(`${NWS}/points/${locationKey(loc)}`);
  } catch (err) {
    if (err instanceof HttpError && err.status === 400) {
      throw new HttpError(400, 'The National Weather Service does not cover that location. Pick a place in the US.');
    }
    throw err;
  }
  const rel = data.properties.relativeLocation?.properties;
  const name = rel?.city ? `${rel.city}, ${rel.state ?? ''}`.replace(/, $/, '') : locationKey(loc);
  return { forecastHourlyUrl: data.properties.forecastHourly, name };
}

/** Rolls NWS hourly periods up into one summary per local date. */
export function summarizeHourly(periods: HourlyPeriod[]): DayWeather[] {
  const byDate = new Map<string, HourlyPeriod[]>();
  for (const p of periods) {
    const date = p.startTime.slice(0, 10); // local date at the forecast location
    byDate.set(date, [...(byDate.get(date) ?? []), p]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, hours]) => {
      const temps = hours.map((h) => (h.temperatureUnit === 'C' ? Math.round((h.temperature * 9) / 5 + 32) : h.temperature));
      const precip = hours.map((h) => h.probabilityOfPrecipitation?.value ?? 0);
      const daytime = hours.filter((h) => h.isDaytime);
      const counts = new Map<string, number>();
      for (const h of daytime.length ? daytime : hours) counts.set(h.shortForecast, (counts.get(h.shortForecast) ?? 0) + 1);
      const summary = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
      return { date, high: Math.max(...temps), low: Math.min(...temps), precipChance: Math.max(...precip), summary };
    });
}

/**
 * The forecast for a location: from cache if fresh, else from NWS. If NWS is down
 * the last cached copy is returned with stale=true.
 */
export async function getForecast(loc: Location): Promise<Forecast> {
  const key = locationKey(loc);
  const { rows } = await query<{ forecast: DayWeather[]; fetched_at: Date }>(
    'SELECT forecast, fetched_at FROM weather_cache WHERE location_key = $1',
    [key],
  );
  const cached = rows[0];
  if (cached && Date.now() - cached.fetched_at.getTime() < CACHE_TTL_MS) {
    return { days: cached.forecast, fetchedAt: cached.fetched_at.toISOString(), stale: false };
  }

  try {
    const point = await lookupPoint(loc);
    const hourly = await nwsGet<{ properties: { periods: HourlyPeriod[] } }>(point.forecastHourlyUrl);
    const days = summarizeHourly(hourly.properties.periods);
    // Keep earlier hours of today from the cache, since NWS only returns hours from now on.
    if (cached) {
      const old = cached.forecast.find((d) => d.date === days[0]?.date);
      if (old && days[0] && old.high !== null && old.low !== null && days[0].high !== null && days[0].low !== null) {
        days[0] = {
          ...days[0],
          high: Math.max(days[0].high, old.high),
          low: Math.min(days[0].low, old.low),
          precipChance: Math.max(days[0].precipChance ?? 0, old.precipChance ?? 0),
        };
      }
    }
    const { rows: saved } = await query<{ fetched_at: Date }>(
      `INSERT INTO weather_cache (location_key, forecast, fetched_at) VALUES ($1, $2, now())
       ON CONFLICT (location_key) DO UPDATE SET forecast = EXCLUDED.forecast, fetched_at = EXCLUDED.fetched_at
       RETURNING fetched_at`,
      [key, JSON.stringify(days)],
    );
    return { days, fetchedAt: saved[0]!.fetched_at.toISOString(), stale: false };
  } catch (err) {
    if (cached) {
      console.warn(`NWS unavailable, using cached forecast for ${key}:`, (err as Error).message);
      logEvent('system.weather_fallback', { location: key, error: (err as Error).message });
      return { days: cached.forecast, fetchedAt: cached.fetched_at.toISOString(), stale: true };
    }
    throw err;
  }
}

export interface WeatherResult {
  forecast: Forecast | null;
  /** Why there is no forecast, if there isn't one. */
  problem: string | null;
}

/** Never throws: outfit planning must keep working without weather. */
export async function getForecastSafe(loc: { latitude?: number | null; longitude?: number | null } | null): Promise<WeatherResult> {
  if (loc?.latitude == null || loc.longitude == null) {
    return { forecast: null, problem: 'Set your location in Settings to get weather-aware outfits.' };
  }
  try {
    return { forecast: await getForecast({ latitude: loc.latitude, longitude: loc.longitude }), problem: null };
  } catch (err) {
    console.warn('Forecast failed:', (err as Error).message);
    return { forecast: null, problem: 'The weather service is unavailable right now; outfits ignore weather until it is back.' };
  }
}
