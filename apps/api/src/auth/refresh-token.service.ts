import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { apiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { REFRESH_TOKEN_TTL_MS } from './auth.constants.js';

export interface IssuedRefreshToken {
  token: string;
  expiresAt: Date;
}

class TokenAlreadyRotated extends Error {}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class RefreshTokenService {
  constructor(private readonly prisma: PrismaService) {}

  /** Issues a token. Omit `familyId` to start a new family (a new login). */
  async issue(userId: string, familyId: string = randomUUID()): Promise<IssuedRefreshToken> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
    await this.prisma.refreshToken.create({
      data: { userId, familyId, tokenHash: hashToken(token), expiresAt },
    });
    return { token, expiresAt };
  }

  /**
   * Exchanges a valid token for a new one in the same family. Presenting a token
   * that was already rotated means it leaked, so the whole family is revoked.
   */
  async rotate(token: string): Promise<IssuedRefreshToken & { userId: string; familyId: string }> {
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!existing) throw this.invalid();
    if (existing.revokedAt) {
      await this.revokeFamily(existing.familyId);
      throw this.invalid();
    }
    if (existing.expiresAt <= new Date()) throw this.invalid();

    try {
      const next = await this.prisma.$transaction(async (tx) => {
        const fresh = randomBytes(32).toString('base64url');
        const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
        const created = await tx.refreshToken.create({
          data: {
            userId: existing.userId,
            familyId: existing.familyId,
            tokenHash: hashToken(fresh),
            expiresAt,
          },
        });
        const { count } = await tx.refreshToken.updateMany({
          where: { id: existing.id, revokedAt: null },
          data: { revokedAt: new Date(), replacedById: created.id },
        });
        if (count === 0) throw new TokenAlreadyRotated();
        return { token: fresh, expiresAt };
      });
      return { ...next, userId: existing.userId, familyId: existing.familyId };
    } catch (error) {
      if (!(error instanceof TokenAlreadyRotated)) throw error;
      await this.revokeFamily(existing.familyId);
      throw this.invalid();
    }
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Revokes the family of the given token, if it exists. Used by logout. */
  async revokeByToken(token: string): Promise<void> {
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (existing) await this.revokeFamily(existing.familyId);
  }

  private invalid(): UnauthorizedException {
    return new UnauthorizedException(
      apiError('AUTH_REFRESH_INVALID', 'Refresh token is invalid or expired'),
    );
  }
}
