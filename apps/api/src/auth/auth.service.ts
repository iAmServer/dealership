import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@dealership/database';
import type { AuthTokenResponse, AuthUser, LoginRequest } from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ACCESS_TOKEN_TTL_SECONDS } from './auth.constants.js';
import { LoginAttemptLimiter } from './login-attempt-limiter.js';
import { PasswordService } from './password.service.js';
import { RefreshTokenService, type IssuedRefreshToken } from './refresh-token.service.js';
import { claimsFor, toAuthUser } from './tokens.js';

export interface Session {
  response: AuthTokenResponse;
  refreshToken: IssuedRefreshToken;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly passwords: PasswordService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly limiter: LoginAttemptLimiter,
  ) {}

  async login({ email, password }: LoginRequest, clientIp: string): Promise<Session> {
    const normalizedEmail = email.toLowerCase();
    const limiterKey = `${clientIp}|${normalizedEmail}`;
    this.limiter.assertAllowed(limiterKey);

    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    const passwordMatches = await this.passwords.verify(user?.passwordHash, password);
    if (!user || !passwordMatches || !user.isActive) {
      this.limiter.recordFailure(limiterKey);
      // One message for every case, so callers can't tell which part was wrong.
      throw new UnauthorizedException(
        apiError('AUTH_INVALID_CREDENTIALS', 'Invalid email or password'),
      );
    }
    this.limiter.reset(limiterKey);
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.session(user, await this.refreshTokens.issue(user.id));
  }

  async refresh(token: string | undefined): Promise<Session> {
    if (!token) {
      throw new UnauthorizedException(apiError('AUTH_REFRESH_INVALID', 'Refresh token is missing'));
    }
    const rotated = await this.refreshTokens.rotate(token);
    const user = await this.prisma.user.findUnique({ where: { id: rotated.userId } });
    if (!user?.isActive) {
      await this.refreshTokens.revokeFamily(rotated.familyId);
      throw new UnauthorizedException(apiError('AUTH_REFRESH_INVALID', 'Account is not active'));
    }
    return this.session(user, rotated);
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.refreshTokens.revokeByToken(token);
  }

  async currentUser(userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.isActive) {
      throw new UnauthorizedException(apiError('AUTH_UNAUTHENTICATED', 'Authentication required'));
    }
    return toAuthUser(user);
  }

  private async session(user: User, refreshToken: IssuedRefreshToken): Promise<Session> {
    const accessToken = await this.jwt.signAsync({ ...claimsFor(user) });
    return {
      response: { accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS, user: toAuthUser(user) },
      refreshToken,
    };
  }
}
