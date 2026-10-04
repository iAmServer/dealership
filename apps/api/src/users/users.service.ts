import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type User } from '@dealership/database';
import type { AuthPrincipal, StaffUser } from '@dealership/types';
import { PasswordService } from '../auth/password.service.js';
import { toAuthUser } from '../auth/tokens.js';
import { apiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateUserInput, UpdateUserInput } from './users.schemas.js';

const toStaffUser = (user: User): StaffUser => ({
  ...toAuthUser(user),
  isActive: user.isActive,
  lastLoginAt: user.lastLoginAt?.toISOString(),
});

/** Staff of one dealership (Settings → Users). Super admins are never listed or editable here. */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  async list(dealershipId: string): Promise<StaffUser[]> {
    const users = await this.prisma.user.findMany({
      where: { dealershipId },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    return users.map(toStaffUser);
  }

  /** Another dealership's user is reported as not found, never as forbidden. */
  async get(dealershipId: string, userId: string): Promise<StaffUser> {
    return toStaffUser(await this.find(dealershipId, userId));
  }

  async create(dealershipId: string, { password, ...input }: CreateUserInput): Promise<StaffUser> {
    try {
      const user = await this.prisma.user.create({
        data: { ...input, dealershipId, passwordHash: await this.passwords.hash(password) },
      });
      return toStaffUser(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException(apiError('CONFLICT', 'A user with this email already exists'));
      throw error;
    }
  }

  /**
   * Admins can't demote or deactivate themselves, so a dealership always keeps one.
   * Deactivating signs the user out everywhere (their refresh tokens are revoked).
   */
  async update(
    dealershipId: string,
    userId: string,
    input: UpdateUserInput,
    principal: AuthPrincipal,
  ): Promise<StaffUser> {
    await this.find(dealershipId, userId);
    const self = userId === principal.userId;
    if (self && (input.isActive === false || (input.role && input.role !== principal.role)))
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', "You can't change your own role or deactivate yourself"),
      );
    const user = await this.prisma.user.update({ where: { id: userId }, data: input });
    if (input.isActive === false)
      await this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    return toStaffUser(user);
  }

  private async find(dealershipId: string, userId: string): Promise<User> {
    const user = await this.prisma.user.findFirst({ where: { id: userId, dealershipId } });
    if (!user) throw new NotFoundException(apiError('NOT_FOUND', 'User not found'));
    return user;
  }
}
