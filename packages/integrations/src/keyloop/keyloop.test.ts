import { describe, expect, it } from 'vitest';
import { KeyloopClient } from './keyloop.client.js';
import { KeyloopDealershipProvider } from './keyloop.provider.js';

describe('KeyloopDealershipProvider (placeholder)', () => {
  it('reports every capability as not implemented instead of returning invented data', async () => {
    const provider = new KeyloopDealershipProvider(new KeyloopClient({}), 'dealership-1');
    const calls = [
      () => provider.searchInventory(),
      () => provider.getVehicle(),
      () => provider.findCustomer(),
      () => provider.getServiceHistory(),
      () => provider.getAppointments(),
      () => provider.createAppointment(),
      () => provider.rescheduleAppointment(),
      () => provider.cancelAppointment(),
      () => provider.createLead(),
      () => provider.updateLead(),
    ];
    for (const call of calls)
      await expect(call()).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
    expect(() => provider.client.request()).toThrow(/approved API documentation/);
  });
});
