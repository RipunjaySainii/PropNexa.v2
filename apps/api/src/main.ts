import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { AppConfigService } from './config/app-config.service';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  const config = app.get(AppConfigService);
  await app.listen(config.env.PORT);
  console.log(`${config.brandName} API listening on http://localhost:${config.env.PORT}/api/v1`);
}

void bootstrap();
