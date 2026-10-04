import { describe, expect, it, vi } from 'vitest';
import {
  composeDealershipProvider,
  type CrmProvider,
  type DmsProvider,
} from './dealership-provider.js';
import { RateLimiter } from './rate-limiter.js';

const crm = (dealershipId: string): CrmProvider => ({
  dealershipId,
  findCustomer: vi.fn(async () => null),
  createLead: vi.fn(),
  updateLead: vi.fn(),
});
const dms = (dealershipId: string): DmsProvider => ({
  dealershipId,
  searchInventory: vi.fn(async () => []),
  getVehicle: vi.fn(),
  getServiceHistory: vi.fn(),
  getAppointments: vi.fn(),
  createAppointment: vi.fn(),
  rescheduleAppointment: vi.fn(),
  cancelAppointment: vi.fn(),
  recordAppointmentOutcome: vi.fn(),
});

describe('composeDealershipProvider', () => {
  it('sends customer and lead calls to the CRM, inventory and appointments to the DMS', async () => {
    const c = crm('dealer-a');
    const d = dms('dealer-a');
    const provider = composeDealershipProvider(c, d);
    await provider.findCustomer({ email: 'a@example.com' });
    await provider.searchInventory({});
    expect(c.findCustomer).toHaveBeenCalledWith({ email: 'a@example.com' });
    expect(d.searchInventory).toHaveBeenCalledWith({});
    expect(provider.dealershipId).toBe('dealer-a');
  });

  it('refuses to pair providers of different dealerships', () => {
    expect(() => composeDealershipProvider(crm('dealer-a'), dms('dealer-b'))).toThrow();
  });
});

describe('RateLimiter', () => {
  it('spaces calls to the configured rate', async () => {
    let clock = 0;
    const waits: number[] = [];
    const limiter = new RateLimiter(
      4,
      () => clock,
      async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    );
    for (let i = 0; i < 4; i++) await limiter.acquire();
    expect(waits).toEqual([250, 250, 250]);
    clock += 1000;
    await limiter.acquire();
    expect(waits).toHaveLength(3);
  });
});
