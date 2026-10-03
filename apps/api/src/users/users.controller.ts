import { Controller, Get, Param } from '@nestjs/common';
import type { AuthUser } from '@dealership/types';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { UsersService } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('users:read')
  list(@CurrentTenant() tenant: TenantContext): Promise<AuthUser[]> {
    return this.users.list(tenant.dealershipId);
  }

  @Get(':id')
  @RequirePermissions('users:read')
  get(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<AuthUser> {
    return this.users.get(tenant.dealershipId, id);
  }
}
