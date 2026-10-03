import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import type { Customer, CustomerDetail, Page } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import {
  createCustomerSchema,
  customerListSchema,
  customerLookupSchema,
  updateCustomerSchema,
  type CreateCustomerInput,
  type CustomerListParams,
  type CustomerLookupInput,
  type UpdateCustomerInput,
} from './customers.schemas.js';
import { CustomersService } from './customers.service.js';

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('customers:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(customerListSchema)) query: CustomerListParams,
  ): Promise<Page<Customer>> {
    return this.customers.list(tenant.dealershipId, query);
  }

  /** Declared before `:id` so "lookup" isn't treated as an id. */
  @Get('lookup')
  @RequirePermissions('customers:read')
  lookup(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(customerLookupSchema)) query: CustomerLookupInput,
  ): Promise<Customer> {
    return this.customers.lookup(tenant.dealershipId, query);
  }

  @Get(':id')
  @RequirePermissions('customers:read')
  get(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<CustomerDetail> {
    return this.customers.get(tenant.dealershipId, id);
  }

  @Post()
  @RequirePermissions('customers:manage')
  @Audited('customer.created', 'Customer')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(createCustomerSchema)) body: CreateCustomerInput,
  ): Promise<Customer> {
    return this.customers.create(tenant.dealershipId, body);
  }

  @Patch(':id')
  @RequirePermissions('customers:manage')
  @Audited('customer.updated', 'Customer')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCustomerSchema)) body: UpdateCustomerInput,
  ): Promise<Customer> {
    return this.customers.update(tenant.dealershipId, id, body);
  }
}
