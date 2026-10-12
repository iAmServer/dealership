import type { ToolContext } from '@dealership/types';
import { describe, expect, it, vi } from 'vitest';
import { ALL_TOOLS } from './catalog.js';
import { ToolExecutor } from './executor.js';
import { fakeDeals, fakeInventory } from './fake-inventory.js';
import { fakeSales, MARIE_HISTORY } from './fake-sales.js';

const MONDAY_TEN = new Date('2026-10-12T10:00:00-03:00').toISOString();

function setup(context: Partial<ToolContext> = {}) {
  const sales = fakeSales();
  const executor = new ToolExecutor(ALL_TOOLS, {
    services: {
      dealership: { getProfile: vi.fn() },
      knowledge: { search: vi.fn(async () => []) },
      inventory: fakeInventory(),
      deals: fakeDeals(),
      ...sales,
    },
  });
  const session = executor.session({
    dealershipId: 'dealer-a',
    conversationId: 'conv-1',
    locale: 'en',
    ...context,
  });
  return { store: sales.store, session };
}

const brakes = {
  description: 'Squealing noise when braking, for a week',
  category: 'BRAKES',
  urgency: 'SAFETY',
  symptoms: ['squealing when braking'],
  vehicle: { year: 2019, make: 'Nissan', model: 'Rogue' },
};

describe('getServiceHistory', () => {
  it('is refused for an unverified customer, without counting as a failure', async () => {
    const { session } = setup({ customerId: 'cust-marie' });
    expect(await session.call('getServiceHistory', {})).toMatchObject({
      ok: false,
      errorCode: 'CUSTOMER_NOT_VERIFIED',
    });
    expect(session.failures).toBe(0);
  });

  it('returns the verified customer’s history', async () => {
    const { session } = setup({ customerId: 'cust-marie', customerVerified: true });
    expect((await session.call('getServiceHistory', {})).data).toEqual({
      count: 2,
      records: MARIE_HISTORY,
    });
  });

  it('can never be unlocked by the model', async () => {
    const { session } = setup({ customerId: 'cust-marie' });
    expect(await session.call('getServiceHistory', { customerVerified: true })).toMatchObject({
      errorCode: 'FORBIDDEN_ARGUMENT',
    });
  });
});

describe('createServiceRequest', () => {
  it('needs a name and a contact for a new customer', async () => {
    const { session, store } = setup();
    expect(await session.call('createServiceRequest', brakes)).toMatchObject({
      ok: false,
      errorCode: 'CONTACT_REQUIRED',
    });
    expect(store.serviceRequests).toHaveLength(0);
  });

  it('saves the request with the intake, then updates the same one', async () => {
    const { session, store } = setup();
    const first = await session.call('createServiceRequest', {
      ...brakes,
      firstName: 'Marie',
      lastName: 'Leblanc',
      email: 'marie@example.com',
    });
    expect(first.data).toEqual({ serviceRequestId: 'sr-1', status: 'OPEN', created: true });
    expect(session.context).toMatchObject({ customerId: 'cust-marie', serviceRequestId: 'sr-1' });
    expect(store.serviceRequests[0]).toMatchObject({
      customerId: 'cust-marie',
      conversationId: 'conv-1',
      category: 'BRAKES',
      urgency: 'SAFETY',
    });

    const again = await session.call('createServiceRequest', brakes);
    expect(again.data).toMatchObject({ serviceRequestId: 'sr-1', created: false });
    expect(store.serviceRequests).toHaveLength(1);
  });
});

describe('service visits', () => {
  it('books a SERVICE slot linked to the request, and never with an inventory vehicle', async () => {
    const { session, store } = setup({ customerId: 'cust-marie' });
    await session.call('createServiceRequest', brakes);
    expect(
      await session.call('createAppointment', {
        type: 'SERVICE',
        startsAt: MONDAY_TEN,
        vehicleId: 'veh-rogue-sv',
        customerConfirmed: true,
      }),
    ).toMatchObject({ errorCode: 'INVALID_INPUT' });
    const booked = await session.call('createAppointment', {
      type: 'SERVICE',
      startsAt: MONDAY_TEN,
      customerConfirmed: true,
    });
    expect(booked).toMatchObject({ ok: true, data: { type: 'SERVICE', status: 'SCHEDULED' } });
    expect(store.appointments[0]).toMatchObject({ serviceRequestId: 'sr-1' });
  });
});
