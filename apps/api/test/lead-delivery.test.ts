import { validateAdf } from '@dealership/integrations';
import type { INestApplication } from '@nestjs/common';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SalesToolsService } from '../src/ai/sales-tools.service.js';
import { LeadDeliveryService } from '../src/notifications/lead-delivery.service.js';
import { NOTIFICATIONS_QUEUE } from '../src/notifications/notifications.tokens.js';
import { createTestApp } from './app.js';
import {
  accessTokenFor,
  cleanup,
  createDealership,
  createUser,
  testPrisma,
  testRunId,
} from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-adf-a-${runId}`;
const B = `test-adf-b-${runId}`;
const CRM = `leads-${runId}@crm.example.com`;

let app: INestApplication;
let token: string;
const context = (dealershipId: string, conversation: string) => ({
  dealershipId,
  conversationId: `conv-${conversation}-${runId}`,
  locale: 'fr-CA' as const,
});
const messages = (dealershipId: string) =>
  prisma.notification.findMany({
    where: { dealershipId, purpose: 'lead.adf' },
    orderBy: { createdAt: 'asc' },
  });

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await createUser(prisma, {
    email: `admin-${runId}@adf-test.example.com`,
    role: 'DEALERSHIP_ADMIN',
    dealershipId: A,
  });
  app = await createTestApp();
  token = await accessTokenFor(app, `admin-${runId}@adf-test.example.com`);
});

afterAll(async () => {
  await app
    .get<Queue>(NOTIFICATIONS_QUEUE)
    .obliterate({ force: true })
    .catch(() => undefined);
  await app?.close();
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('ADF/XML lead delivery (integration — needs PostgreSQL and Redis)', () => {
  it('is set up with the CRM’s lead address in Settings → Integrations', async () => {
    const put = (adfEmail: string | null) =>
      request(app.getHttpServer())
        .put('/integrations/lead-delivery')
        .set('Authorization', `Bearer ${token}`)
        .send({ adfEmail });
    await put('not-an-email').expect(400);
    const { body } = await put(CRM).expect(200);
    expect(body.leadDelivery).toEqual({ adfEmail: CRM });
  });

  it('sends a valid ADF lead for each new or updated lead from the assistant, once per version', async () => {
    const sales = app.get(SalesToolsService);
    const captured = await sales.capture(context(A, 'fr'), {
      firstName: 'Élodie',
      lastName: "D'Amours",
      email: `elodie-${runId}@example.com`,
      notes: 'Veut un essai routier & un prix <taxes incluses>.',
    });
    const [first] = await messages(A);
    expect(first).toMatchObject({
      channel: 'EMAIL',
      to: CRM,
      internal: true,
      status: 'QUEUED',
      customerId: captured.customerId,
      subject: "Lead: Élodie D'Amours",
    });
    expect(validateAdf(first!.body)).toEqual([]);
    expect(first!.body).toContain('<prospect status="new">');
    expect(first!.body).toContain('D&apos;Amours');
    expect(first!.body).toContain('&amp; un prix &lt;taxes incluses&gt;');
    expect(first!.body).toContain('Preferred language: French');
    expect(first!.attachments).toEqual([
      expect.objectContaining({ filename: 'lead.xml', contentType: 'application/xml' }),
    ]);
    expect(await app.get<Queue>(NOTIFICATIONS_QUEUE).getJob(first!.id)).toBeTruthy();

    // The same version again sends nothing; an update is a resend.
    await app.get(LeadDeliveryService).deliver(A, captured.leadId, 'new');
    expect(await messages(A)).toHaveLength(1);
    // As in a chat turn, the tools remember the customer and lead they created.
    const updated = await sales.update(
      { ...context(A, 'fr'), customerId: captured.customerId, leadId: captured.leadId },
      { note: 'Préfère samedi matin.' },
    );
    expect(updated?.leadId).toBe(captured.leadId);
    const all = await messages(A);
    expect(all).toHaveLength(2);
    expect(all[1]!.body).toContain('<prospect status="resend">');
    expect(all[1]!.body).toContain('Préfère samedi matin.');
  });

  it('sends nothing for a dealership without a lead address', async () => {
    await app.get(SalesToolsService).capture(context(B, 'en'), {
      firstName: 'Sam',
      lastName: 'Other',
      phone: '+15065550190',
    });
    expect(await messages(B)).toEqual([]);
  });
});
