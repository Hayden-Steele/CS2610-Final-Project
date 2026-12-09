import { query } from '../db/pool.js';
import { notFound } from '../lib/http.js';

export interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  display_name: string;
  latitude: number | null;
  longitude: number | null;
  location_name: string | null;
  timezone: string;
  is_admin: boolean;
  token_version: number;
  last_login_at: Date | null;
  created_at: Date;
}

export async function getUser(id: number): Promise<UserRow> {
  const { rows } = await query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
  if (!rows[0]) throw notFound('User');
  return rows[0];
}

export function toUserDto(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.display_name,
    latitude: u.latitude,
    longitude: u.longitude,
    locationName: u.location_name,
    timezone: u.timezone,
    isAdmin: u.is_admin,
  };
}
