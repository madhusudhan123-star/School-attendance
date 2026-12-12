import 'dotenv/config';

export interface AppConfig {
  databaseUrl: string;
  sessionSecret: string;
  environment: string;
  port: number;
}

export function loadConfig(): AppConfig {
  const environment = process.env.APP_ENV ?? 'development';
  const sessionSecret = process.env.SESSION_SECRET ?? '';
  const databaseUrl = process.env.DATABASE_URL ?? '';

  if (sessionSecret.length < 32) {
    throw new Error('Set SESSION_SECRET to at least 32 characters.');
  }
  if (environment !== 'development' && sessionSecret.startsWith('local-demo-only')) {
    throw new Error('A unique SESSION_SECRET is required outside development.');
  }
  if (!databaseUrl.startsWith('postgresql://') && !databaseUrl.startsWith('postgres://')) {
    throw new Error('DATABASE_URL must be a PostgreSQL connection URL.');
  }

  return {
    databaseUrl,
    sessionSecret,
    environment,
    port: Number.parseInt(process.env.PORT ?? '8000', 10)
  };
}
