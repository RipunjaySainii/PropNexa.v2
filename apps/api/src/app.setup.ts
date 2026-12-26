import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppConfigService } from './config/app-config.service';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

export function configureApp(app: INestApplication): void {
  const config = app.get(AppConfigService);
  const expressInstance = app.getHttpAdapter().getInstance() as {
    disable?: (setting: string) => void;
    set?: (setting: string, value: unknown) => void;
  };
  expressInstance.disable?.('x-powered-by');
  expressInstance.set?.('trust proxy', config.env.TRUST_PROXY);
  app.use(
    helmet({
      contentSecurityPolicy: config.isProduction ? undefined : false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: config.isProduction
        ? { maxAge: 15552000, includeSubDomains: true }
        : false,
    }),
  );
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');

  const allowedOrigins = new Set(config.corsOrigins);
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
  });
  app.useGlobalFilters(new AllExceptionsFilter(config.env.ERROR_WEBHOOK_URL));

  if (!config.isProduction) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle(`${config.brandName} API`)
      .setDescription(`${config.brandName} real estate partner marketplace API`)
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }
}
