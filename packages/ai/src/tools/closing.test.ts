import { calculateCashTotal, calculatePayment, resolveDealRules } from '@dealership/config';
import type { ToolContext } from '@dealership/types';
import { describe, expect, it, vi } from 'vitest';
import { ALL_TOOLS } from './catalog.js';
import { RESERVED_ARGUMENTS } from './define-tool.js';
import { ToolExecutor } from './executor.js';
import { fakeDeals, fakeInventory } from './fake-inventory.js';
import { fakeSales } from './fake-sales.js';

const rules = resolveDealRules({ name: 'Rallye Demo Nissan', province: 'NB' }, null);
const ROGUE = 37_998;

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

/** A customer on file with an open lead, as createLead leaves them. */
async function withLead(context: Partial<ToolContext> = {}) {
  const setupResult = setup(context);
  await setupResult.session.call('createLead', {
    firstName: 'Marie',
    lastName: 'Leblanc',
    email: 'marie@example.com',
    phone: '+15065550111',
  });
  return setupResult;
}

const finance = { stockId: 'veh-rogue-sv', product: 'finance', termMonths: 72 } as const;

describe('quotes with protection products and delivery', () => {
  it('adds products and the delivery fee from the dealership settings, financed and taxed', async () => {
    const { session } = setup();
    const result = await session.call('calculatePayment', {
      ...finance,
      productIds: ['prod-kote'],
      delivery: true,
    });
    const expected = calculatePayment(rules, {
      product: 'finance',
      price: ROGUE,
      addOns: 899 + 299,
      down: 0,
      tradeValue: 0,
      termMonths: 72,
      apr: rules.rateByCreditTier.fair.minApr,
      frequency: 'biweekly',
    });
    expect(result.data).toMatchObject({
      payment: expected.payment,
      protectionProducts: [
        { productId: 'prod-kote', name: 'Diamond Kote paint protection', price: 899 },
      ],
      deliveryFee: 299,
    });
  });

  it('refuses a product the dealership does not sell (or retired), and delivery it does not offer', async () => {
    const { session, store } = setup();
    for (const id of ['prod-unknown', 'prod-retired'])
      expect(
        await session.call('calculatePayment', { ...finance, productIds: [id] }),
      ).toMatchObject({ ok: false, errorCode: 'PRODUCT_NOT_FOUND' });
    store.closingSettings.deliveryEnabled = false;
    expect(await session.call('calculatePayment', { ...finance, delivery: true })).toMatchObject({
      ok: false,
      errorCode: 'DELIVERY_NOT_OFFERED',
    });
  });

  it('quotes cash as an all-in price with no payment', async () => {
    const { session } = setup();
    const result = await session.call('calculatePayment', {
      stockId: 'veh-rogue-sv',
      product: 'cash',
      productIds: ['prod-shield'],
      down: 1_000,
    });
    expect(result.data).toMatchObject({
      product: 'cash',
      ...calculateCashTotal(rules, { price: ROGUE, addOns: 499, down: 1_000, tradeValue: 0 }),
    });
    expect(result.data).not.toHaveProperty('payment');
  });

  it('needs a term for finance and lease', async () => {
    const { session } = setup();
    expect(
      await session.call('calculatePayment', { stockId: 'veh-rogue-sv', product: 'lease' }),
    ).toMatchObject({ ok: false, errorCode: 'TERM_REQUIRED' });
  });
});

describe('getClosingOptions', () => {
  it('lists active products and delivery, and never the credit application URL', async () => {
    const { session } = setup();
    const { data } = await session.call('getClosingOptions', {});
    expect(data).toMatchObject({
      products: [{ id: 'prod-kote' }, { id: 'prod-shield' }],
      pickup: true,
      delivery: { offered: true, fee: 299, area: 'Within 100 km of Moncton' },
      creditApplicationAvailable: true,
    });
    expect(JSON.stringify(data)).not.toContain('apply.example');
  });
});

describe('recordDeal', () => {
  it('records the server quote, not numbers from the model, and moves the lead to DEAL_AGREED', async () => {
    const { session, store } = await withLead();
    const result = await session.call('recordDeal', {
      ...finance,
      productIds: ['prod-kote'],
      fulfilment: 'DELIVERY',
      deliveryAddress: '12 Main St, Moncton',
      preferredTiming: 'Saturday morning',
    });
    expect(result).toMatchObject({ ok: true, data: { recorded: true, leadStatus: 'DEAL_AGREED' } });
    expect(store.leads[0]!.status).toBe('DEAL_AGREED');
    expect(store.deals).toEqual([
      expect.objectContaining({
        stockId: 'veh-rogue-sv',
        structure: 'finance',
        listPrice: ROGUE,
        products: [expect.objectContaining({ price: 899 })],
        fulfilment: 'DELIVERY',
        deliveryFee: 299,
        deliveryAddress: '12 Main St, Moncton',
        status: 'AGREED',
      }),
    ]);
  });

  it('replaces an earlier agreement when the customer changes their mind', async () => {
    const { session, store } = await withLead();
    await session.call('recordDeal', { ...finance, fulfilment: 'PICKUP' });
    await session.call('recordDeal', { ...finance, termMonths: 84, fulfilment: 'PICKUP' });
    expect(store.deals.map((d) => d.status)).toEqual(['CANCELLED', 'AGREED']);
  });

  it('records nothing for a rule violation, a missing address, a missing lead or a retired product', async () => {
    const { session, store } = await withLead();
    expect(
      (await session.call('recordDeal', { ...finance, termMonths: 30, fulfilment: 'PICKUP' })).data,
    ).toMatchObject({ rejected: true, code: 'TERM_NOT_ALLOWED' });
    expect(await session.call('recordDeal', { ...finance, fulfilment: 'DELIVERY' })).toMatchObject({
      errorCode: 'DELIVERY_ADDRESS_REQUIRED',
    });
    expect(
      await session.call('recordDeal', {
        ...finance,
        productIds: ['prod-retired'],
        fulfilment: 'PICKUP',
      }),
    ).toMatchObject({ errorCode: 'PRODUCT_NOT_FOUND' });
    expect(store.deals).toEqual([]);

    const noLead = setup();
    expect(
      await noLead.session.call('recordDeal', { ...finance, fulfilment: 'PICKUP' }),
    ).toMatchObject({ errorCode: 'NO_LEAD' });
  });

  it('never moves a won lead', async () => {
    const { session, store } = await withLead();
    store.leads[0]!.status = 'WON';
    expect(await session.call('recordDeal', { ...finance, fulfilment: 'PICKUP' })).toMatchObject({
      ok: false,
    });
    expect(store.deals).toEqual([]);
  });
});

describe('credit application consent', () => {
  it('returns the statement to say, and sends only after a clear yes from the customer', async () => {
    const { session, store } = await withLead();
    const offer = await session.call('requestCreditCheck', { channel: 'EMAIL' });
    expect(offer.data).toMatchObject({ destination: 'm•••@example.com' });
    expect((offer.data as { statement: string }).statement).toContain('yes or no');
    expect(store.creditChecks[0]).toMatchObject({ status: 'PENDING', sent: false });

    session.context.customerSaid = 'yes but what rate?';
    expect((await session.call('confirmCreditConsent', {})).data).toEqual({
      status: 'unclear',
      channel: 'EMAIL',
    });
    expect(store.creditChecks[0]!.sent).toBe(false);

    session.context.customerSaid = 'Yes, I agree';
    expect((await session.call('confirmCreditConsent', {})).data).toEqual({
      status: 'sent',
      channel: 'EMAIL',
    });
    expect(store.creditChecks[0]).toMatchObject({
      status: 'CONSENTED',
      customerReply: 'Yes, I agree',
    });
  });

  it("can't be told what the customer said: the reply comes from the runtime only", async () => {
    expect(RESERVED_ARGUMENTS).toContain('customerSaid');
    const { session } = await withLead({ customerSaid: 'no' });
    await session.call('requestCreditCheck', { channel: 'SMS' });
    expect(await session.call('confirmCreditConsent', { customerSaid: 'yes' })).toMatchObject({
      ok: false,
      errorCode: 'FORBIDDEN_ARGUMENT',
    });
    expect((await session.call('confirmCreditConsent', {})).data).toMatchObject({
      status: 'declined',
    });
  });

  it('needs a configured credit application', async () => {
    const { session, store } = await withLead();
    store.closingSettings.creditApplicationUrl = null;
    expect(await session.call('requestCreditCheck', { channel: 'EMAIL' })).toMatchObject({
      errorCode: 'CREDIT_APPLICATION_NOT_CONFIGURED',
    });
  });
});
