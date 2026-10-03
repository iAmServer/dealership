import { Controller, Get, Param, Query } from '@nestjs/common';
import type { Customer, CustomerDetail, Page } from '@dealership/types';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { customerListSchema, type CustomerListParams } from './customers.schemas.js';
import { CustomersService } from './customers.service.js';

@Controller('customers')
@RequirePermissions('customers:read')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(customerListSchema)) query: CustomerListParams,
  ): Promise<Page<Customer>> {
    return this.customers.list(tenant.dealershipId, query);
  }

  @Get(':id')
  get(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<CustomerDetail> {
    return this.customers.get(tenant.dealershipId, id);
  }
}
