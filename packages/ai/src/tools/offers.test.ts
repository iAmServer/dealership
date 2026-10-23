import type { ToolContext } from '@dealership/types';
import { describe, expect, it, vi } from 'vitest';
import { ALL_TOOLS } from './catalog.js';
import { ToolExecutor } from './executor.js';
import { fakeDeals, fakeInventory, SCENARIO_VEHICLES } from './fake-inventory.js';
import { fakeSales } from './fake-sales.js';

// Rogue SV, $37,998: the default rules let the assistant take $500 off alone (the lower of
// $500 and 2%), so it can agree to $37,498 without a manager.
const ROGUE = SCENARIO_VEHICLES.find((v) => v.id === 'veh-rogue-sv')!;

function setup(floors: Record<string, number> = {}, context: Partial<ToolContext> = {}) {
  const executor = new ToolExecutor(ALL_TOOLS, {
    services: {
      dealership: { getProfile: vi.fn() },
      knowledge: { search: vi.fn(async () => []) },
      inventory: fakeInventory(SCENARIO_VEHICLES, floors),
      deals: fakeDeals(),
      ...fakeSales(),
    },
  });
  return executor.session({ dealershipId: 'dealer-a', locale: 'en', ...context });
}

const offer = (session: ReturnType<typeof setup>, offerPrice: number) =>
  session.call('checkOffer', { stockId: ROGUE.id, offerPrice });

describe('checkOffer', () => {
  it('needs no discount for an offer at or above the current price', async () => {
    const session = setup();
    expect((await offer(session, 38_000)).data).toEqual({
      status: 'at_price',
      stockId: ROGUE.id,
      price: 37_998,
    });
    expect(session.context.appliedDiscounts).toBeUndefined();
  });

  it('works out and applies the discount within the limit, so later quotes use the new price', async () => {
    const session = setup();
    expect((await offer(session, 37_600)).data).toEqual({
      status: 'applied',
      stockId: ROGUE.id,
      listPrice: 37_998,
      discount: 398,
      newPrice: 37_600,
    });
    expect(session.context.appliedDiscounts).toEqual({ [ROGUE.id]: 398 });
    const quote = await session.call('calculatePayment', {
      stockId: ROGUE.id,
      product: 'finance',
      termMonths: 72,
      creditTier: 'good',
    });
    expect(quote.ok).toBe(true);
    // A price below the new one is still refused: the floor follows the applied discount.
    const lower = await session.call('calculatePayment', {
      stockId: ROGUE.id,
      product: 'finance',
      termMonths: 72,
      creditTier: 'good',
      price: 37_000,
    });
    expect(lower.data).toMatchObject({ rejected: true, code: 'PRICE_BELOW_ALLOWED' });
  });

  it('sends an offer above the limit to a manager when there is no floor', async () => {
    const session = setup();
    expect((await offer(session, 30_000)).data).toEqual({
      status: 'needs_approval',
      stockId: ROGUE.id,
      offerPrice: 30_000,
    });
    expect(session.context.appliedDiscounts).toBeUndefined();
  });

  it('refuses an offer below the floor, offering what the assistant may agree to alone', async () => {
    const session = setup({ [ROGUE.vin]: 36_500 });
    const result = await offer(session, 36_000);
    expect(result.data).toEqual({
      status: 'below_floor',
      stockId: ROGUE.id,
      offerPrice: 36_000,
      lowestPrice: 37_498,
    });
    // The floor itself never reaches the model.
    expect(JSON.stringify(result)).not.toContain('36500');
    expect(session.context.appliedDiscounts).toBeUndefined();
  });

  it('never offers below the floor, even within the discount limit', async () => {
    const session = setup({ [ROGUE.vin]: 37_700 });
    expect((await offer(session, 37_600)).data).toMatchObject({
      status: 'below_floor',
      lowestPrice: 37_700,
    });
  });

  it('sends an offer between the floor and the limit to a manager', async () => {
    const session = setup({ [ROGUE.vin]: 36_500 });
    expect((await offer(session, 36_600)).data).toMatchObject({ status: 'needs_approval' });
  });

  it("doesn't find another dealership's vehicle", async () => {
    const session = setup({}, { dealershipId: 'dealer-b' });
    expect(await offer(session, 37_000)).toMatchObject({
      ok: false,
      errorCode: 'VEHICLE_NOT_FOUND',
    });
  });
});

describe('applyDiscount with a floor price', () => {
  it('refuses a discount that goes below the floor, without revealing it', async () => {
    const session = setup({ [ROGUE.vin]: 37_600 });
    const result = await session.call('applyDiscount', {
      stockId: ROGUE.id,
      amount: 450,
      reason: 'Customer is $450 over budget',
    });
    expect(result.data).toEqual({ status: 'below_floor', lowestPrice: 37_600 });
    expect(session.context.appliedDiscounts).toBeUndefined();
  });

  it('applies a discount that stays above the floor', async () => {
    const session = setup({ [ROGUE.vin]: 37_000 });
    const result = await session.call('applyDiscount', {
      stockId: ROGUE.id,
      amount: 450,
      reason: 'Customer is $450 over budget',
    });
    expect(result.data).toMatchObject({ status: 'applied', newPrice: 37_548 });
  });
});
