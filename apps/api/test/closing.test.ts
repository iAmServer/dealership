import type { ToolExecutor, ToolSession } from '@dealership/ai';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOOL_EXECUTOR } from '../src/ai/ai.tokens.js';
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
const A = `test-closing-a-${runId}`;
const B = `test-closing-b-${runId}`;
const email = (who: string) => `${who}-${runId}@closing-test.example.com`;
const ADMIN = email('admin');
const AGENT = email('agent');
const ADMIN_B = email('admin-b');
const vin = `1N4BL4BV${runId.slice(0, 5).toUpperCase()}0001`;
const URL = 'https://apply.example/closing-test';

let app: INestApplication;
let executor: ToolExecutor;
let adminToken: string;
let agentToken: string;
let adminBToken: string;
let conversationCount = 0;

/** A fresh conversation with a customer on file and an open lead, as createLead leaves it. */
async function chatWithLead(locale: 'en' | 'fr-CA' = 'en') {
  const conversation = await prisma.conversation.create({
    data: { dealershipId: A, channel: 'WEB_CHAT', locale },
  });
  const chat: ToolSession = executor.session({
    dealershipId: A,
    conversationId: conversation.id,
    locale,
  });
  const n = ++conversationCount;
  await chat.call('createLead', {
    firstName: 'Marie',
    lastName: `Leblanc${n}`,
    email: email(`marie${n}`),
    phone: `+1506555${String(1000 + n)}`,
  });
  return { chat, conversationId: conversation.id };
}

/** What the turn service saves after the agent's reply. */
const say = (conversationId: string, content: string) =>
  prisma.message.create({ data: { dealershipId: A, conversationId, role: 'ASSISTANT', content } });

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await createUser(prisma, { email: ADMIN, role: 'DEALERSHIP_ADMIN', dealershipId: A });
  await createUser(prisma, { email: AGENT, role: 'SALES_AGENT', dealershipId: A });
  await createUser(prisma, { email: ADMIN_B, role: 'DEALERSHIP_ADMIN', dealershipId: B });
  await prisma.vehicle.create({
    data: {
      id: `${A}-sv`,
      dealershipId: A,
      vin,
      make: 'Nissan',
      model: 'Rogue',
      trim: 'SV',
      year: 2026,
      condition: 'NEW',
      status: 'AVAILABLE',
      price: 37_998,
    },
  });
  app = await createTestApp();
  executor = app.get(TOOL_EXECUTOR);
  adminToken = await accessTokenFor(app, ADMIN);
  agentToken = await accessTokenFor(app, AGENT);
  adminBToken = await accessTokenFor(app, ADMIN_B);
});

afterAll(async () => {
  await app?.close();
  await prisma.leadActivity.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.message.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.conversation.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], [ADMIN, AGENT, ADMIN_B]);
  await prisma.$disconnect();
});

const api = () => request(app.getHttpServer());

describe('Settings → Closing (integration — needs PostgreSQL)', () => {
  it('starts with nothing offered, saves settings, and audits the change', async () => {
    const before = await api()
      .get('/closing/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(before.body).toEqual({
      creditApplicationUrl: null,
      deliveryEnabled: false,
      deliveryFee: null,
      deliveryArea: null,
    });
    await api()
      .put('/closing/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ creditApplicationUrl: 'http://insecure.example/apply' })
      .expect(400);
    const saved = await api()
      .put('/closing/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        creditApplicationUrl: URL,
        deliveryEnabled: true,
        deliveryFee: 299,
        deliveryArea: 'Within 100 km of Moncton',
      })
      .expect(200);
    expect(saved.body).toMatchObject({ creditApplicationUrl: URL, deliveryFee: 299 });
    expect(
      await prisma.auditLog.count({
        where: { dealershipId: A, action: 'closingSettings.updated' },
      }),
    ).toBe(1);
    await api()
      .put('/closing/settings')
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ deliveryEnabled: false })
      .expect(403);
  });

  it("manages protection products, and another dealership's product is not found", async () => {
    const created = await api()
      .post('/closing/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Diamond Kote', description: 'Paint protection', price: 899 })
      .expect(201);
    expect(created.body).toMatchObject({ name: 'Diamond Kote', price: 899, active: true });
    await api()
      .patch(`/closing/products/${created.body.id}`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({ price: 1 })
      .expect(404);
    const list = await api()
      .get('/closing/products')
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200);
    expect(list.body).toEqual([expect.objectContaining({ id: created.body.id })]);
    const retired = await prisma.protectionProduct.create({
      data: { dealershipId: A, name: 'Retired', price: 1, active: false },
    });
    const options = await executor
      .session({ dealershipId: A, locale: 'en' })
      .call('getClosingOptions', {});
    expect(options.data).toMatchObject({
      products: [{ id: created.body.id }],
      delivery: { offered: true, fee: 299 },
      creditApplicationAvailable: true,
    });
    expect(JSON.stringify(options.data)).not.toContain(URL);
    expect(JSON.stringify(options.data)).not.toContain(retired.id);
  });
});

describe('closing tools through the API services (integration — needs PostgreSQL)', () => {
  it('records the agreed deal, moves the lead to DEAL_AGREED as the AI, and replaces it on a change', async () => {
    const product = await prisma.protectionProduct.findFirstOrThrow({
      where: { dealershipId: A, active: true },
    });
    const { chat } = await chatWithLead();
    const first = await chat.call('recordDeal', {
      stockId: `${A}-sv`,
      product: 'finance',
      termMonths: 72,
      productIds: [product.id],
      fulfilment: 'DELIVERY',
      deliveryAddress: '12 Main St, Moncton',
    });
    expect(first).toMatchObject({ ok: true, data: { recorded: true, leadStatus: 'DEAL_AGREED' } });
    const leadId = chat.context.leadId!;
    expect(await prisma.lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({
      status: 'DEAL_AGREED',
    });
    const history = await prisma.leadActivity.findMany({
      where: { leadId },
      orderBy: { createdAt: 'asc' },
    });
    expect(history.filter((a) => a.type === 'STATUS_CHANGED').map((a) => a.toValue)).toEqual([
      'QUALIFIED',
      'DEAL_AGREED',
    ]);
    expect(history.every((a) => a.actorType === 'AI')).toBe(true);
    expect(history.some((a) => a.note?.includes('delivery to 12 Main St, Moncton'))).toBe(true);

    await chat.call('recordDeal', {
      stockId: `${A}-sv`,
      product: 'cash',
      fulfilment: 'PICKUP',
    });
    const deals = await prisma.deal.findMany({ where: { leadId }, orderBy: { createdAt: 'asc' } });
    expect(deals.map((d) => [d.structure, d.status])).toEqual([
      ['FINANCE', 'CANCELLED'],
      ['CASH', 'AGREED'],
    ]);

    const closing = await api()
      .get(`/leads/${leadId}/closing`)
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200);
    expect(closing.body.deal).toMatchObject({ structure: 'cash', fulfilment: 'PICKUP' });
    await api()
      .get(`/leads/${leadId}/closing`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .expect(404);
  });

  it('never moves a won lead to DEAL_AGREED', async () => {
    const { chat } = await chatWithLead();
    await prisma.lead.update({ where: { id: chat.context.leadId! }, data: { status: 'WON' } });
    expect(
      await chat.call('recordDeal', { stockId: `${A}-sv`, product: 'cash', fulfilment: 'PICKUP' }),
    ).toMatchObject({ ok: false, errorCode: 'LEAD_INVALID_TRANSITION' });
    expect(await prisma.deal.count({ where: { leadId: chat.context.leadId! } })).toBe(0);
  });

  it('sends the credit link only after the statement was said and the customer said yes', async () => {
    const { chat, conversationId } = await chatWithLead();
    const offer = await chat.call('requestCreditCheck', { channel: 'EMAIL' });
    expect(offer).toMatchObject({ ok: true });
    const { statement } = offer.data as { statement: string };
    expect(statement).toContain(`Test ${A}`);

    // Called in the same turn, before the customer could answer.
    chat.context.customerSaid = 'yes';
    expect(await chat.call('confirmCreditConsent', {})).toMatchObject({
      errorCode: 'CONSENT_NOT_ASKED',
    });

    await say(conversationId, `**${statement}**`);
    chat.context.customerSaid = 'yes but wait';
    expect((await chat.call('confirmCreditConsent', {})).data).toEqual({
      status: 'unclear',
      channel: 'EMAIL',
    });
    expect(
      await prisma.notification.count({ where: { dealershipId: A, purpose: 'credit-check.link' } }),
    ).toBe(0);

    chat.context.customerSaid = 'Yes, I agree';
    chat.context.spoken = true;
    expect((await chat.call('confirmCreditConsent', {})).data).toEqual({
      status: 'sent',
      channel: 'EMAIL',
    });
    const request = await prisma.creditCheckRequest.findFirstOrThrow({ where: { conversationId } });
    expect(request).toMatchObject({
      status: 'CONSENTED',
      customerReply: 'Yes, I agree',
      consentVia: 'VOICE',
      statement,
    });
    const notification = await prisma.notification.findUniqueOrThrow({
      where: { id: request.notificationId! },
    });
    expect(notification).toMatchObject({
      channel: 'EMAIL',
      requested: true,
      purpose: 'credit-check.link',
    });
    expect(notification.body).toContain(URL);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { dealershipId: A, action: 'creditCheck.consented', entityId: request.id },
    });
    expect(audit).toMatchObject({ actorType: 'AI' });
    expect(audit.changes).toMatchObject({ customerReply: 'Yes, I agree', statement });

    const recorded = await api()
      .get(`/leads/${chat.context.leadId}/closing`)
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(200);
    expect(recorded.body.creditChecks).toEqual([
      expect.objectContaining({ status: 'CONSENTED', sent: true, customerReply: 'Yes, I agree' }),
    ]);
  });

  it('records a no, and an opt-out blocks the link', async () => {
    const declined = await chatWithLead('fr-CA');
    const offer = await declined.chat.call('requestCreditCheck', { channel: 'SMS' });
    await say(declined.conversationId, (offer.data as { statement: string }).statement);
    declined.chat.context.customerSaid = 'Non merci';
    expect((await declined.chat.call('confirmCreditConsent', {})).data).toMatchObject({
      status: 'declined',
    });
    expect(
      await prisma.creditCheckRequest.findFirstOrThrow({
        where: { conversationId: declined.conversationId },
      }),
    ).toMatchObject({ status: 'DECLINED', notificationId: null });

    const optedOut = await chatWithLead();
    // The customer texted STOP after the chat gave implied consent.
    await prisma.customerConsent.update({
      where: {
        dealershipId_customerId_channel: {
          dealershipId: A,
          customerId: optedOut.chat.context.customerId!,
          channel: 'SMS',
        },
      },
      data: { status: 'REVOKED', source: 'INBOUND_SMS' },
    });
    expect(await optedOut.chat.call('requestCreditCheck', { channel: 'SMS' })).toMatchObject({
      errorCode: 'CHANNEL_OPTED_OUT',
    });
  });
});
