import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toAuthUser } from '../auth/tokens.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(dealershipId: string): Promise<AuthUser[]> {
    const users = await this.prisma.user.findMany({
      where: { dealershipId },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    return users.map(toAuthUser);
  }

  /** Another dealership's user is reported as not found, never as forbidden. */
  async get(dealershipId: string, userId: string): Promise<AuthUser> {
    const user = await this.prisma.user.findFirst({ where: { id: userId, dealershipId } });
    if (!user) throw new NotFoundException(apiError('NOT_FOUND', 'User not found'));
    return toAuthUser(user);
  }
}
