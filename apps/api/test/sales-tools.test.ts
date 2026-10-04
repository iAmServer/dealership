import type { ToolExecutor, ToolSession } from '@dealership/ai';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOOL_EXECUTOR } from '../src/ai/ai.tokens.js';
import { createTestApp } from './app.js';
import { cleanup, createDealership, testPrisma, testRunId } from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-sales-a-${runId}`;
const B = `test-sales-b-${runId}`;
const vin = (n: number) =>
  `1N4BL4BV${runId.slice(0, 5).toUpperCase()}${String(n).padStart(4, '0')}`;
const email = (who: string) => `${who}-${runId}@sales-tools-test.example.com`;

/** A Tuesday at least a week ahead, as a local date (sales is open on weekdays by default). */
function upcomingTuesday(): string {
  const day = new Date(Date.now() + 8 * 24 * 3600_000);
  while (day.getUTCDay() !== 2) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

let app: INestApplication;
let executor: ToolExecutor;
const session = (dealershipId = A): ToolSession =>
  executor.session({ dealershipId, locale: 'fr-CA', conversationId: `conv-${runId}` });

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  const rogue = { make: 'Nissan', model: 'Rogue', year: 2026, condition: 'NEW' as const };
  await prisma.vehicle.createMany({
    data: [
      { ...rogue, id: `${A}-sv`, dealershipId: A, vin: vin(1), status: 'AVAILABLE' },
      { ...rogue, id: `${A}-sl`, dealershipId: A, vin: vin(2), status: 'SOLD' },
      { ...rogue, id: `${B}-sv`, dealershipId: B, vin: vin(3), status: 'AVAILABLE' },
    ],
  });
  await prisma.customer.create({
    data: {
      id: `${A}-marie`,
      dealershipId: A,
      firstName: 'Marie',
      lastName: 'Leblanc',
      email: email('marie'),
    },
  });
  app = await createTestApp();
  executor = app.get(TOOL_EXECUTOR);
});

afterAll(async () => {
  await app?.close();
  await prisma.leadActivity.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('sales tools through the API services (integration — needs PostgreSQL)', () => {
  it("recognizes a customer only within the conversation's dealership, and reveals nothing", async () => {
    const own = session();
    expect(await own.call('findCustomer', { email: email('marie') })).toMatchObject({
      ok: true,
      data: { found: true },
    });
    expect(own.context.customerId).toBe(`${A}-marie`);
    const other = session(B);
    expect((await other.call('findCustomer', { email: email('marie') })).data).toEqual({
      found: false,
    });
    expect(other.context.customerId).toBeUndefined();
  });

  it('creates the customer and lead as the AI, then updates the same lead', async () => {
    const chat = session();
    const first = await chat.call('createLead', {
      firstName: 'Luc',
      lastName: 'Cormier',
      phone: '506 555 0199',
      vehicleId: `${A}-sv`,
      notes: 'Wants AWD',
    });
    expect(first).toMatchObject({ ok: true, data: { status: 'NEW', created: true } });
    const customer = await prisma.customer.findFirstOrThrow({
      where: { id: chat.context.customerId },
    });
    expect(customer).toMatchObject({
      dealershipId: A,
      phone: '+15065550199',
      preferredLocale: 'fr-CA',
    });

    const again = await chat.call('createLead', {
      firstName: 'Luc',
      lastName: 'Cormier',
      email: email('luc'),
    });
    expect(again.data).toMatchObject({ created: false });
    expect(await prisma.lead.count({ where: { dealershipId: A, customerId: customer.id } })).toBe(
      1,
    );

    expect(
      await chat.call('createLead', {
        firstName: 'X',
        lastName: 'Y',
        phone: '5065550100',
        vehicleId: `${B}-sv`,
      }),
    ).toMatchObject({ ok: false, errorCode: 'VEHICLE_NOT_FOUND' });
  });

  it('books a confirmed test drive, links it to the lead and records the lead history', async () => {
    const chat = session();
    await chat.call('createLead', { firstName: 'Ana', lastName: 'Roy', email: email('ana') });
    const date = upcomingTuesday();
    const availability = await chat.call('findAppointmentAvailability', {
      type: 'TEST_DRIVE',
      date,
      days: 1,
    });
    const slots = (
      availability.data as { slots: { startsAt: string; localDate: string; weekday: number }[] }
    ).slots;
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every((slot) => slot.localDate === date && slot.weekday === 2)).toBe(true);

    const request = { type: 'TEST_DRIVE', startsAt: slots[0]!.startsAt, customerConfirmed: true };
    expect(
      await chat.call('createAppointment', { ...request, vehicleId: `${A}-sl` }),
    ).toMatchObject({
      ok: false,
      errorCode: 'VEHICLE_NOT_AVAILABLE',
    });
    const booked = await chat.call('createAppointment', { ...request, vehicleId: `${A}-sv` });
    expect(booked).toMatchObject({ ok: true, data: { status: 'SCHEDULED', localDate: date } });

    const lead = await prisma.lead.findFirstOrThrow({
      where: { id: chat.context.leadId },
      include: { appointments: true, activities: { orderBy: { createdAt: 'asc' } } },
    });
    expect(lead.status).toBe('APPOINTMENT_SET');
    expect(lead.appointments).toHaveLength(1);
    expect(lead.activities.map((a) => [a.type, a.toValue, a.actorType])).toEqual([
      ['CREATED', 'NEW', 'AI'],
      ['STATUS_CHANGED', 'QUALIFIED', 'AI'],
      ['STATUS_CHANGED', 'APPOINTMENT_SET', 'AI'],
    ]);

    const tradeIn = await chat.call('recordTradeIn', {
      year: 2018,
      make: 'Honda',
      model: 'Civic',
      mileageKm: 120000,
    });
    expect(tradeIn.data).toEqual({ recorded: true, savedToLead: true, valuation: null });
  });

  it('needs a customer on file before booking', async () => {
    const result = await session().call('createAppointment', {
      type: 'SALES_VISIT',
      startsAt: new Date(Date.now() + 10 * 24 * 3600_000).toISOString(),
      customerConfirmed: true,
    });
    expect(result).toMatchObject({ ok: false, errorCode: 'CUSTOMER_REQUIRED' });
  });
});
