import { Client } from 'pg';
import { parseCliDatabaseArg, resolveDatabaseUrl } from './db-url';
import { applySchemaToUrl } from './apply-schema';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const DATABASE_NAME_PATTERN = /^propnexa(_[a-z0-9_]+)?$/;
const IDENTIFIER_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function quoteIdentifier(value: string): string {
  if (!IDENTIFIER_PATTERN.test(value)) {
    throw new Error(`Unsafe SQL identifier: ${value}`);
  }
  return `"${value}"`;
}

export async function resetDatabase(databaseUrl: string): Promise<void> {
  const target = new URL(databaseUrl);
  const hostname = target.hostname.replace(/^\[|\]$/g, '') || 'localhost';
  if (!LOOPBACK_HOSTS.has(hostname)) {
    throw new Error('Refusing to reset a non-local database host');
  }
  const databaseName = decodeURIComponent(target.pathname.replace(/^\//, ''));
  if (!DATABASE_NAME_PATTERN.test(databaseName)) {
    throw new Error(`Refusing to reset database "${databaseName}" (must start with propnexa)`);
  }
  const username = decodeURIComponent(target.username);
  if (!IDENTIFIER_PATTERN.test(username)) {
    throw new Error('Unsafe database username');
  }

  const maintenance = new URL(target.toString());
  maintenance.pathname = '/postgres';
  const client = new Client({ connectionString: maintenance.toString() });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(databaseName)} WITH (FORCE)`);
    await client.query(
      `CREATE DATABASE ${quoteIdentifier(databaseName)} OWNER ${quoteIdentifier(username)}`,
    );
  } finally {
    await client.end();
  }

  await applySchemaToUrl(target.toString());
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const databaseName = parseCliDatabaseArg(argv);
  const url = resolveDatabaseUrl(databaseName);
  await resetDatabase(url);
  console.log(`Reset and applied db/schema.sql to ${new URL(url).pathname.slice(1)}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Failed to reset database:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
