import { Global, Module } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { ConsoleOtpSender } from './console.otp-sender';
import { OTP_SENDER } from './otp-sender';

@Global()
@Module({
  providers: [
    {
      provide: OTP_SENDER,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => {
        if (config.env.OTP_DRIVER !== 'console') {
          throw new Error(`Unsupported OTP_DRIVER: ${config.env.OTP_DRIVER}`);
        }
        return new ConsoleOtpSender();
      },
    },
  ],
  exports: [OTP_SENDER],
})
export class OtpModule {}
