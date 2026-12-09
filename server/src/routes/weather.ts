import { Router } from 'express';
import { uid } from '../middleware/auth.js';
import { getUser } from '../services/users.js';
import { getForecastSafe } from '../services/weather.js';

export const weatherRouter = Router();

weatherRouter.get('/', async (req, res) => {
  const user = await getUser(uid(req));
  const { forecast, problem } = await getForecastSafe(user);
  res.json({
    locationName: user.location_name,
    days: forecast?.days ?? [],
    fetchedAt: forecast?.fetchedAt ?? null,
    stale: forecast?.stale ?? false,
    problem,
  });
});
