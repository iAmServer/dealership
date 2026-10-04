import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import type { ApiEnv } from '@dealership/config/node';
import { API_ENV } from '../config/api-env.js';
import { ACCESS_TOKEN_TTL_SECONDS } from './auth.constants.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginAttemptLimiter } from './login-attempt-limiter.js';
import { PasswordService } from './password.service.js';
import { RefreshTokenService } from './refresh-token.service.js';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => ({
        secret: env.JWT_SECRET,
        signOptions: { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_TTL_SECONDS },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, LoginAttemptLimiter, PasswordService, RefreshTokenService],
  // JwtAuthGuard is registered globally in AppModule and needs JwtService.
  exports: [JwtModule, PasswordService],
})
export class AuthModule {}
