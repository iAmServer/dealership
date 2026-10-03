export interface TenantContext {
  dealershipId: string;
  /** True when a SUPER_ADMIN chose this dealership explicitly. */
  actingAsSuperAdmin: boolean;
}
