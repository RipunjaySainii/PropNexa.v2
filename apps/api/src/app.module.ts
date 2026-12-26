import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppConfigModule } from './config/config.module';
import { AppConfigService } from './config/app-config.service';
import { PostgresThrottlerStorage } from './common/throttling/postgres-throttler.storage';
import { ThrottlingModule } from './common/throttling/throttling.module';
import { DbModule } from './db/db.module';
import { StorageModule } from './adapters/storage/storage.module';
import { OtpModule } from './adapters/otp/otp.module';
import { EmailModule } from './adapters/email/email.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { AdminModule } from './modules/admin/admin.module';
import { ReferenceModule } from './modules/reference/reference.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { FilesModule } from './modules/files/files.module';
import { PartnersModule } from './modules/partners/partners.module';
import { BuildersModule } from './modules/builders/builders.module';
import { MandatesModule } from './modules/mandates/mandates.module';
import { InquiriesModule } from './modules/inquiries/inquiries.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { LeadsModule } from './modules/leads/leads.module';
import { DisputesModule } from './modules/disputes/disputes.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { HealthModule } from './modules/health/health.module';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { MfaGuard } from './common/guards/mfa.guard';

@Module({
  imports: [
    AppConfigModule,
    JwtModule.register({}),
    ThrottlerModule.forRootAsync({
      imports: [AppConfigModule, ThrottlingModule],
      inject: [AppConfigService, PostgresThrottlerStorage],
      useFactory: (config: AppConfigService, storage: PostgresThrottlerStorage) => ({
        storage,
        throttlers: [
          {
            name: 'default',
            ttl: config.env.RATE_LIMIT_AUTH_TTL_SECONDS * 1000,
            limit: config.env.RATE_LIMIT_AUTH_LIMIT,
          },
        ],
      }),
    }),
    DbModule,
    ThrottlingModule,
    StorageModule,
    OtpModule,
    EmailModule,
    AuditModule,
    AuthModule,
    AdminModule,
    ReferenceModule,
    ProjectsModule,
    FilesModule,
    PartnersModule,
    BuildersModule,
    MandatesModule,
    InquiriesModule,
    PrivacyModule,
    NotificationsModule,
    LeadsModule,
    DisputesModule,
    BookingsModule,
    LedgerModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: MfaGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
