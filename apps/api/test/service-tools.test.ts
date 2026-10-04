import type { ToolExecutor, ToolSession } from '@dealership/ai';
import type { ToolContext } from '@dealership/types';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOOL_EXECUTOR } from '../src/ai/ai.tokens.js';
import { createTestApp } from './app.js';
import { cleanup, createDealership, testPrisma, testRunId } from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-svc-tools-a-${runId}`;
const B = `test-svc-tools-b-${runId}`;
const id = (name: string) => `${name}-${runId}`;
const email = (who: string) => `${who}-${runId}@service-tools-test.example.com`;

/** A Wednesday at least a week ahead, as a local date (service is open on weekdays). */
function upcomingWednesday(): string {
  const day = new Date(Date.now() + 8 * 24 * 3600_000);
  while (day.getUTCDay() !== 3) day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

let app: INestApplication;
let executor: ToolExecutor;
const session = (context: Partial<ToolContext> = {}): ToolSession =>
  executor.session({
    dealershipId: A,
    conversationId: id('conv'),
    locale: 'en',
    ...context,
  });

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await prisma.customer.createMany({
    data: [
      { id: id('ada'), dealershipId: A, firstName: 'Ada', lastName: 'Roy', email: email('ada') },
      { id: id('bob'), dealershipId: B, firstName: 'Bob', lastName: 'Other' },
    ],
  });
  await prisma.customerVehicle.create({
    data: {
      id: id('ada-rogue'),
      dealershipId: A,
      customerId: id('ada'),
      vin: id('V1'),
      year: 2019,
      make: 'Nissan',
      model: 'Rogue',
    },
  });
  await prisma.serviceRecord.create({
    data: {
      dealershipId: A,
      customerId: id('ada'),
      customerVehicleId: id('ada-rogue'),
      serviceDate: new Date('2026-05-02'),
      mileage: 88000,
      description: 'Oil change',
    },
  });
  await prisma.conversation.create({
    data: { id: id('conv'), dealershipId: A, channel: 'WEB_CHAT' },
  });
  app = await createTestApp();
  executor = app.get(TOOL_EXECUTOR);
});

afterAll(async () => {
  await app?.close();
  await prisma.appointment.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.serviceRequest.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.conversation.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

const brakes = {
  description: 'Squealing noise when braking',
  category: 'BRAKES',
  urgency: 'SAFETY',
  symptoms: ['squeal when braking'],
  vehicle: { year: 2019, make: 'nissan', model: 'rogue' },
};

describe('service tools through the API services (integration — needs PostgreSQL)', () => {
  it('reads history only for a verified customer, and only their own', async () => {
    expect(await session({ customerId: id('ada') }).call('getServiceHistory', {})).toMatchObject({
      ok: false,
      errorCode: 'CUSTOMER_NOT_VERIFIED',
    });
    const verified = session({ customerId: id('ada'), customerVerified: true });
    expect((await verified.call('getServiceHistory', {})).data).toEqual({
      count: 1,
      records: [
        {
          serviceDate: '2026-05-02',
          vehicle: '2019 Nissan Rogue',
          mileageKm: 88000,
          description: 'Oil change',
        },
      ],
    });
    // Another dealership's customer id resolves to nothing here.
    const other = session({ customerId: id('bob'), customerVerified: true });
    expect((await other.call('getServiceHistory', {})).data).toEqual({ count: 0, records: [] });
  });

  it('creates one service request per conversation, matched to the vehicle on file', async () => {
    const chat = session();
    expect(await chat.call('createServiceRequest', brakes)).toMatchObject({
      ok: false,
      errorCode: 'CONTACT_REQUIRED',
    });
    const created = await chat.call('createServiceRequest', {
      ...brakes,
      firstName: 'Ada',
      lastName: 'Roy',
      email: email('ada'),
    });
    expect(created).toMatchObject({ ok: true, data: { status: 'OPEN', created: true } });
    const again = await chat.call('createServiceRequest', {
      ...brakes,
      description: 'Squeal, worse now',
    });
    expect(again.data).toMatchObject({ created: false });

    const requests = await prisma.serviceRequest.findMany({ where: { dealershipId: A } });
    expect(requests).toEqual([
      expect.objectContaining({
        customerId: id('ada'),
        customerVehicleId: id('ada-rogue'),
        conversationId: id('conv'),
        category: 'BRAKES',
        description: 'Squeal, worse now',
        symptoms: expect.objectContaining({ urgency: 'SAFETY' }),
      }),
    ]);
  });

  it('books a confirmed service visit linked to the request', async () => {
    const chat = session({ customerId: id('ada') });
    await chat.call('createServiceRequest', brakes);
    const date = upcomingWednesday();
    const slots = await chat.call('findAppointmentAvailability', {
      type: 'SERVICE',
      date,
      days: 1,
    });
    const [first] = (slots.data as { slots: { startsAt: string }[] }).slots;
    const booked = await chat.call('createAppointment', {
      type: 'SERVICE',
      startsAt: first!.startsAt,
      customerConfirmed: true,
    });
    expect(booked).toMatchObject({ ok: true, data: { type: 'SERVICE', localDate: date } });
    const appointment = await prisma.appointment.findFirstOrThrow({
      where: { id: (booked.data as { appointmentId: string }).appointmentId },
    });
    expect(appointment).toMatchObject({
      type: 'SERVICE',
      customerId: id('ada'),
      serviceRequestId: chat.context.serviceRequestId,
    });
  });
});
