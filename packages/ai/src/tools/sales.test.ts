import type { ToolContext } from '@dealership/types';
import { describe, expect, it, vi } from 'vitest';
import { ALL_TOOLS } from './catalog.js';
import { ToolExecutor } from './executor.js';
import { fakeDeals, fakeInventory } from './fake-inventory.js';
import { fakeSales } from './fake-sales.js';

const SATURDAY = '2026-10-10';
const TEN_AM = new Date(`${SATURDAY}T10:00:00-03:00`).toISOString();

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
  const session = executor.session({ dealershipId: 'dealer-a', locale: 'en', ...context });
  return { store: sales.store, session };
}

const marie = { firstName: 'Marie', lastName: 'Leblanc', email: 'MARIE@example.com' };

describe('findCustomer', () => {
  it('says only whether the customer is on file, and remembers who it is for later tools', async () => {
    const { session } = setup();
    expect(await session.call('findCustomer', { phone: '(506) 555-0111' })).toEqual({
      tool: 'findCustomer',
      ok: true,
      data: { found: true },
    });
    expect(session.context.customerId).toBe('cust-marie');
    expect((await session.call('findCustomer', { email: 'nobody@example.com' })).data).toEqual({
      found: false,
    });
  });

  it("never replaces the conversation's known customer, and validates contact details", async () => {
    const { session } = setup({ customerId: 'cust-known' });
    await session.call('findCustomer', { email: 'marie@example.com' });
    expect(session.context.customerId).toBe('cust-known');
    expect(await session.call('findCustomer', {})).toMatchObject({ errorCode: 'INVALID_INPUT' });
    expect(await session.call('findCustomer', { phone: '123' })).toMatchObject({
      errorCode: 'INVALID_INPUT',
    });
  });
});

describe('createLead and updateLead', () => {
  it('creates a customer and a lead, then updates the same open lead instead of duplicating it', async () => {
    const { session, store } = setup();
    const first = await session.call('createLead', {
      firstName: 'Luc',
      lastName: 'Cormier',
      phone: '506-555-0199',
      vehicleId: 'veh-rogue-sv',
    });
    expect(first.data).toEqual({ leadId: 'lead-1', status: 'NEW', created: true });
    expect(store.customers.at(-1)).toMatchObject({ firstName: 'Luc', phone: '+15065550199' });
    expect(session.context).toMatchObject({ customerId: 'cust-2', leadId: 'lead-1' });

    const again = await session.call('createLead', { ...marie, notes: 'Wants AWD' });
    // The conversation's customer wins over the contact given the second time.
    expect(again.data).toEqual({ leadId: 'lead-1', status: 'NEW', created: false });
    expect(store.leads).toHaveLength(1);
  });

  it('may only qualify a lead: winning or losing it is up to staff', async () => {
    const { session } = setup();
    // No lead and no contact yet: nothing is saved, and the conversation simply goes on.
    expect((await session.call('updateLead', { note: 'x' })).data).toEqual({
      saved: false,
      keptInConversation: true,
    });
    expect(session.failures).toBe(0);
    await session.call('createLead', marie);
    expect((await session.call('updateLead', { status: 'QUALIFIED' })).data).toEqual({
      leadId: 'lead-1',
      status: 'QUALIFIED',
    });
    expect(await session.call('updateLead', { status: 'WON' })).toMatchObject({
      errorCode: 'INVALID_INPUT',
    });
  });

  it('never accepts a customer or lead id from the model', async () => {
    const { session } = setup();
    expect(
      await session.call('updateLead', { note: 'x', leadId: 'lead-of-someone-else' }),
    ).toMatchObject({ errorCode: 'FORBIDDEN_ARGUMENT' });
  });
});

describe('booking', () => {
  it('lists real slots, then books only a confirmed time for a customer on file', async () => {
    const { session, store } = setup();
    const slots = await session.call('findAppointmentAvailability', {
      type: 'TEST_DRIVE',
      date: SATURDAY,
      days: 1,
    });
    expect(slots.data).toMatchObject({
      count: 2,
      slots: [{ startsAt: TEN_AM, localDate: SATURDAY, localTime: '10:00', weekday: 6 }, {}],
    });
    const request = { type: 'TEST_DRIVE', startsAt: TEN_AM, vehicleId: 'veh-rogue-sv' };

    expect(await session.call('createAppointment', request)).toMatchObject({
      errorCode: 'INVALID_INPUT',
    });
    expect(
      await session.call('createAppointment', { ...request, customerConfirmed: true }),
    ).toMatchObject({ ok: false, errorCode: 'CUSTOMER_REQUIRED' });

    await session.call('createLead', marie);
    const booked = await session.call('createAppointment', { ...request, customerConfirmed: true });
    expect(booked).toMatchObject({
      ok: true,
      data: { appointmentId: 'appt-1', status: 'SCHEDULED', localTime: '10:00' },
    });
    expect(store.leads[0]!.status).toBe('APPOINTMENT_SET');
    expect(store.appointments[0]).toMatchObject({ customerId: 'cust-marie', leadId: 'lead-1' });

    expect(
      await session.call('createAppointment', { ...request, customerConfirmed: true }),
    ).toMatchObject({ ok: false, errorCode: 'SLOT_UNAVAILABLE' });
  });

  it("won't book a test drive of a sold vehicle, or without a vehicle", async () => {
    const { session } = setup({ customerId: 'cust-marie' });
    const base = { type: 'TEST_DRIVE', startsAt: TEN_AM, customerConfirmed: true };
    expect(await session.call('createAppointment', base)).toMatchObject({
      errorCode: 'INVALID_INPUT',
    });
    expect(
      await session.call('createAppointment', { ...base, vehicleId: 'veh-rogue-sl' }),
    ).toMatchObject({ ok: false, errorCode: 'VEHICLE_NOT_AVAILABLE' });
  });
});

describe('recordTradeIn', () => {
  it('saves the details to the open lead and never values the vehicle', async () => {
    const { session, store } = setup();
    await session.call('createLead', marie);
    const result = await session.call('recordTradeIn', {
      year: 2019,
      make: 'Nissan',
      model: 'Rogue',
      mileageKm: 98000,
      condition: 'GOOD',
      stillOwing: true,
    });
    expect(result.data).toEqual({ recorded: true, savedToLead: true, valuation: null });
    expect(store.leads[0]!.notes).toEqual([
      'Trade-in: 2019 Nissan Rogue · 98000 km · condition GOOD · owing: yes',
    ]);
  });

  it('still records the details before there is a lead', async () => {
    const { session } = setup();
    const result = await session.call('recordTradeIn', {
      year: 2015,
      make: 'Honda',
      model: 'Civic',
    });
    expect(result.data).toEqual({ recorded: true, savedToLead: false, valuation: null });
  });
});
