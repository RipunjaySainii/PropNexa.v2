import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { RefreshSessionService } from './refresh-session.service';
import { TokenService } from './token.service';
import { TotpService } from './totp.service';

@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController],
  providers: [
    AuthService,
    OtpService,
    RefreshSessionService,
    TokenService,
    TotpService,
  ],
  exports: [AuthService, TokenService],
})
export class AuthModule {}
