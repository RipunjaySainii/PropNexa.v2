import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { LeadExpiryService } from '../modules/leads/lead-expiry.service';

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const expiryService = app.get(LeadExpiryService);
    const result = await expiryService.runOnce();
    console.log(
      JSON.stringify({
        job: 'leads:expire',
        ...result,
        completedAt: new Date().toISOString(),
      }),
    );
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error('Lead expiry job failed:', error);
  process.exitCode = 1;
});
