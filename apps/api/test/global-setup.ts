import { seedDatabase } from '../src/db/seed';
import { resetDatabase } from '../src/db/reset-db';
import { configureTestEnv } from './test-env';

export default async function globalSetup(): Promise<void> {
  const testUrl = configureTestEnv();
  await resetDatabase(testUrl);
  await seedDatabase(testUrl, { print: false });
}
