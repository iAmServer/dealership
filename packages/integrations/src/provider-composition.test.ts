import { describe, expect, it, vi } from 'vitest';
import {
  composeDealershipProvider,
  type CrmProvider,
  type DmsProvider,
  type InventoryProvider,
} from './dealership-provider.js';
import { RateLimiter } from './rate-limiter.js';

const crm = (dealershipId: string): CrmProvider => ({
  dealershipId,
  findCustomer: vi.fn(async () => null),
  createLead: vi.fn(),
  updateLead: vi.fn(),
});
const inventory = (dealershipId: string): InventoryProvider => ({
  dealershipId,
  searchInventory: vi.fn(async () => []),
  getVehicle: vi.fn(),
  ensureReference: vi.fn(async () => {}),
});
const dms = (dealershipId: string): DmsProvider => ({
  dealershipId,
  getServiceHistory: vi.fn(),
  getAppointments: vi.fn(),
  createAppointment: vi.fn(),
  rescheduleAppointment: vi.fn(),
  cancelAppointment: vi.fn(),
  recordAppointmentOutcome: vi.fn(),
});

describe('composeDealershipProvider', () => {
  it('sends leads to the CRM, vehicles to the inventory and appointments to the DMS', async () => {
    const c = crm('dealer-a');
    const i = inventory('dealer-a');
    const d = dms('dealer-a');
    const provider = composeDealershipProvider(c, i, d);
    await provider.findCustomer({ email: 'a@example.com' });
    await provider.searchInventory({});
    await provider.createAppointment({
      customerId: 'c',
      type: 'TEST_DRIVE',
      startsAt: '2026-10-20T13:00:00.000Z',
      vehicleId: 'v-1',
    });
    expect(c.findCustomer).toHaveBeenCalledWith({ email: 'a@example.com' });
    expect(i.searchInventory).toHaveBeenCalledWith({});
    // The vehicle must exist locally before the appointment points at it.
    expect(i.ensureReference).toHaveBeenCalledWith('v-1');
    expect(d.createAppointment).toHaveBeenCalled();
    expect(provider.dealershipId).toBe('dealer-a');
  });

  it('refuses to combine providers of different dealerships', () => {
    expect(() =>
      composeDealershipProvider(crm('dealer-a'), inventory('dealer-a'), dms('dealer-b')),
    ).toThrow(/same dealership/);
    expect(() =>
      composeDealershipProvider(crm('dealer-a'), inventory('dealer-b'), dms('dealer-a')),
    ).toThrow(/same dealership/);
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
