import { Injectable } from '@nestjs/common';
import { generate, generateSecret, generateURI, verify } from 'otplib';
import { BRAND } from '@propnexa/shared';

@Injectable()
export class TotpService {
  generateSecret(): string {
    return generateSecret();
  }

  buildUri(label: string, secret: string, issuer = BRAND.name): string {
    return generateURI({ issuer, label, secret });
  }

  async generateCode(secret: string): Promise<string> {
    return generate({ secret });
  }

  async verifyCode(secret: string, token: string): Promise<boolean> {
    try {
      const result = await verify({ secret, token, epochTolerance: 30 });
      return result.valid === true;
    } catch {
      return false;
    }
  }
}
