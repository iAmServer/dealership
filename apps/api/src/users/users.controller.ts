import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import type { AuthPrincipal, StaffUser } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import {
  createUserSchema,
  updateUserSchema,
  type CreateUserInput,
  type UpdateUserInput,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('users:read')
  list(@CurrentTenant() tenant: TenantContext): Promise<StaffUser[]> {
    return this.users.list(tenant.dealershipId);
  }

  @Get(':id')
  @RequirePermissions('users:read')
  get(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<StaffUser> {
    return this.users.get(tenant.dealershipId, id);
  }

  @Post()
  @RequirePermissions('users:manage')
  @Audited('user.created', 'User')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(createUserSchema)) body: CreateUserInput,
  ): Promise<StaffUser> {
    return this.users.create(tenant.dealershipId, body);
  }

  @Patch(':id')
  @RequirePermissions('users:manage')
  @Audited('user.updated', 'User')
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateUserSchema)) body: UpdateUserInput,
  ): Promise<StaffUser> {
    return this.users.update(tenant.dealershipId, id, body, principal);
  }
}
