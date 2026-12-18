import { loadRootDotenv } from '../config/env';

export function resolveDatabaseUrl(databaseName?: string): string {
  loadRootDotenv();
  const preferred =
    databaseName === 'propnexa_test' && process.env.TEST_DATABASE_URL
      ? process.env.TEST_DATABASE_URL
      : process.env.DATABASE_URL;
  if (!preferred) {
    throw new Error('DATABASE_URL is not set');
  }
  const url = new URL(preferred);
  if (databaseName) {
    url.pathname = `/${databaseName}`;
  }
  return url.toString();
}

export function parseCliDatabaseArg(argv: string[]): string | undefined {
  const index = argv.indexOf('--database');
  if (index >= 0 && argv[index + 1]) return argv[index + 1];
  return undefined;
}
