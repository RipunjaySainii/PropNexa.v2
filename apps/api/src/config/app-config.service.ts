import { Injectable } from '@nestjs/common';
import path from 'node:path';
import {
  durationToSeconds,
  findRepoRoot,
  loadEnv,
  parseCorsOrigins,
  type AppEnv,
} from './env';

export const APP_CONFIG = Symbol('APP_CONFIG');

@Injectable()
export class AppConfigService {
  private readonly value: AppEnv;

  constructor() {
    this.value = loadEnv();
  }

  get env(): AppEnv {
    return this.value;
  }

  get isProduction(): boolean {
    return this.value.NODE_ENV === 'production';
  }

  get brandName(): string {
    return this.value.APP_BRAND_NAME;
  }

  get totpIssuer(): string {
    return this.value.TOTP_ISSUER ?? this.value.APP_BRAND_NAME;
  }

  get accessTtlSeconds(): number {
    return durationToSeconds(this.value.JWT_ACCESS_TTL, 900);
  }

  get refreshTtlMs(): number {
    return this.value.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000;
  }

  get corsOrigins(): string[] {
    return parseCorsOrigins(this.value.CORS_ORIGIN);
  }

  get localUploadRoot(): string {
    return path.resolve(findRepoRoot(), this.value.LOCAL_UPLOAD_DIR);
  }
}
