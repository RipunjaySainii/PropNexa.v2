import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { findRepoRoot } from '../config/env';
import { parseCliDatabaseArg, resolveDatabaseUrl } from './db-url';

export function schemaSqlPath(): string {
  return path.join(findRepoRoot(), 'db', 'schema.sql');
}

export async function applySchemaToUrl(databaseUrl: string): Promise<void> {
  const sqlText = fs.readFileSync(schemaSqlPath(), 'utf8');
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(sqlText);
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw error;
  } finally {
    await client.end();
  }
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const databaseName = parseCliDatabaseArg(argv);
  const url = resolveDatabaseUrl(databaseName);
  await applySchemaToUrl(url);
  console.log(`Applied db/schema.sql to ${new URL(url).pathname.slice(1)}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Failed to apply schema:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
