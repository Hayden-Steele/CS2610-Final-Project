import path from 'node:path';

// Load a local .env file when present (Docker passes env vars directly).
try {
  process.loadEnvFile();
} catch {
  /* no .env file */
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://outfit:outfit@localhost:5432/outfit',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-secret-change-me',
  uploadDir: path.resolve(process.env.UPLOAD_DIR ?? 'uploads'),
  nwsUserAgent: process.env.NWS_USER_AGENT ?? 'OutfitPlanner/1.0 (CS2610 class project)',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  migrateOnStart: process.env.MIGRATE_ON_START !== 'false',
  /** Activity logs older than this are deleted; 0 keeps them forever. */
  logRetentionDays: Number(process.env.LOG_RETENTION_DAYS ?? 90),
};
