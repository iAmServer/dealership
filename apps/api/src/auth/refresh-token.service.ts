import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { REFRESH_REUSE_GRACE_MS, REFRESH_TOKEN_TTL_MS } from './auth.constants.js';
import { addMilliseconds, differenceInMilliseconds } from 'date-fns';

export interface IssuedRefreshToken {
  token: string;
  expiresAt: Date;
}

class TokenAlreadyRotated extends Error {}

type StoredToken = {
  id: string;
  userId: string;
  familyId: string;
  revokedAt: Date | null;
  replacedById: string | null;
};

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class RefreshTokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Issues a token. Omit `familyId` to start a new family (a new login). */
  async issue(userId: string, familyId: string = randomUUID()): Promise<IssuedRefreshToken> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = addMilliseconds(new Date(), REFRESH_TOKEN_TTL_MS);
    await this.prisma.refreshToken.create({
      data: { userId, familyId, tokenHash: hashToken(token), expiresAt },
    });
    return { token, expiresAt };
  }

  /**
   * Exchanges a valid token for a new one in the same family. Presenting a token
   * that was already rotated means it leaked, so the whole family is revoked,
   * unless it is a lost response (see REFRESH_REUSE_GRACE_MS).
   */
  async rotate(
    token: string,
    clientIp: string,
  ): Promise<IssuedRefreshToken & { userId: string; familyId: string }> {
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!existing) throw this.invalid();
    if (existing.expiresAt <= new Date()) throw this.invalid();
    // A rotated token: replace its unused replacement, or treat it as stolen.
    const target = existing.revokedAt ? await this.unusedReplacement(existing) : existing;
    if (!target) {
      await this.revokeReusedFamily(existing, clientIp);
      throw this.invalid();
    }

    try {
      const next = await this.replace(target);
      return { ...next, userId: existing.userId, familyId: existing.familyId };
    } catch (error) {
      if (!(error instanceof TokenAlreadyRotated)) throw error;
      // Two refreshes raced with the same token: the other one won.
      throw this.invalid();
    }
  }

  /** Revokes `token` (only if still active) and issues its replacement in the same family. */
  private replace(token: StoredToken): Promise<IssuedRefreshToken> {
    return this.prisma.$transaction(async (tx) => {
      const fresh = randomBytes(32).toString('base64url');
      const expiresAt = addMilliseconds(new Date(), REFRESH_TOKEN_TTL_MS);
      const created = await tx.refreshToken.create({
        data: {
          userId: token.userId,
          familyId: token.familyId,
          tokenHash: hashToken(fresh),
          expiresAt,
        },
      });
      const { count } = await tx.refreshToken.updateMany({
        where: { id: token.id, revokedAt: null },
        data: { revokedAt: new Date(), replacedById: created.id },
      });
      if (count === 0) throw new TokenAlreadyRotated();
      return { token: fresh, expiresAt };
    });
  }

  /**
   * For a token rotated moments ago, its replacement if that was never used: the
   * client most likely never received it. Anything else is reuse.
   */
  private async unusedReplacement(rotated: StoredToken): Promise<StoredToken | null> {
    const recent =
      rotated.revokedAt &&
      differenceInMilliseconds(new Date(), rotated.revokedAt) <= REFRESH_REUSE_GRACE_MS;
    if (!recent || !rotated.replacedById) return null;
    const replacement = await this.prisma.refreshToken.findUnique({
      where: { id: rotated.replacedById },
    });
    return replacement && !replacement.revokedAt && replacement.familyId === rotated.familyId
      ? replacement
      : null;
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Revokes the family of the given token, if it exists, and returns its user. Used by logout. */
  async revokeByToken(token: string): Promise<string | undefined> {
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!existing) return undefined;
    await this.revokeFamily(existing.familyId);
    return existing.userId;
  }

  private async revokeReusedFamily(
    token: { familyId: string; userId: string },
    clientIp: string,
  ): Promise<void> {
    await this.revokeFamily(token.familyId);
    await this.audit.record({
      action: 'auth.refresh.reuse_detected',
      actorType: 'SYSTEM',
      actorUserId: token.userId,
      changes: { familyId: token.familyId },
      ipAddress: clientIp,
    });
  }

  private invalid(): UnauthorizedException {
    return new UnauthorizedException(
      apiError('AUTH_REFRESH_INVALID', 'Refresh token is invalid or expired'),
    );
  }
}
