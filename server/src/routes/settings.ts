import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { isValidTimeZone } from '../lib/dates.js';
import { HttpError } from '../lib/http.js';
import { uid } from '../middleware/auth.js';
import { audit } from '../middleware/requestLog.js';
import { getUser, toUserDto, type UserRow } from '../services/users.js';
import { lookupPoint } from '../services/weather.js';
import { config } from '../config.js';

export const settingsRouter = Router();

settingsRouter.get('/', async (req, res) => {
  res.json({ settings: toUserDto(await getUser(uid(req))) });
});

settingsRouter.put('/', async (req, res) => {
  const body = z
    .object({
      displayName: z.string().trim().max(80).optional(),
      timezone: z.string().refine(isValidTimeZone, 'Unknown time zone').optional(),
      location: z
        .object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })
        .nullable()
        .optional(),
    })
    .parse(req.body);
  const user = await getUser(uid(req));

  let { latitude, longitude, location_name } = user;
  if (body.location === null) {
    latitude = longitude = location_name = null;
  } else if (body.location) {
    // Confirms NWS covers the spot and gets a friendly name for it.
    const point = await lookupPoint(body.location);
    latitude = body.location.latitude;
    longitude = body.location.longitude;
    location_name = point.name;
  }

  const { rows } = await query<UserRow>(
    `UPDATE users SET display_name = $1, timezone = $2, latitude = $3, longitude = $4, location_name = $5
      WHERE id = $6 RETURNING *`,
    [body.displayName ?? user.display_name, body.timezone ?? user.timezone, latitude, longitude, location_name, user.id],
  );
  const after = rows[0]!;
  const changes: Record<string, unknown> = {};
  if (after.display_name !== user.display_name) changes.displayName = { from: user.display_name, to: after.display_name };
  if (after.timezone !== user.timezone) changes.timezone = { from: user.timezone, to: after.timezone };
  if (after.location_name !== user.location_name || after.latitude !== user.latitude || after.longitude !== user.longitude) {
    changes.location = { from: user.location_name, to: after.location_name, latitude: after.latitude, longitude: after.longitude };
  }
  audit(req, 'settings.update', { entityType: 'user', entityId: user.id, details: { changes } });
  res.json({ settings: toUserDto(after) });
});

/** City search for the location picker (Open-Meteo geocoding, US only). */
settingsRouter.get('/geocode', async (req, res) => {
  const { q } = z.object({ q: z.string().trim().min(2).max(100) }).parse(req.query);
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', q);
  url.searchParams.set('count', '8');
  url.searchParams.set('countryCode', 'US');
  url.searchParams.set('language', 'en');
  const r = await fetch(url, { headers: { 'User-Agent': config.nwsUserAgent }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!r?.ok) throw new HttpError(502, 'Place search is unavailable right now');
  const data = (await r.json()) as {
    results?: Array<{ name: string; admin1?: string; latitude: number; longitude: number; postcodes?: string[] }>;
  };
  audit(req, 'settings.geocode', { details: { q, results: data.results?.length ?? 0 } });
  res.json({
    results: (data.results ?? []).map((p) => ({
      name: [p.name, p.admin1].filter(Boolean).join(', '),
      latitude: p.latitude,
      longitude: p.longitude,
    })),
  });
});
