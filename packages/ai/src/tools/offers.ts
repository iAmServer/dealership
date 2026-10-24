import { maxDiscountWithoutApproval } from '@dealership/config';
import { z } from 'zod';
import { defineTool, ToolError } from './define-tool.js';

const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * The lowest price the assistant may agree to on its own: the list price less its discount
 * limit, and never below the unit's floor. Which of the two it is stays server-side.
 */
export const lowestAgentPrice = (listPrice: number, maxDiscount: number, floor: number | null) =>
  cents(Math.max(listPrice - maxDiscount, floor ?? 0));

/**
 * The customer names a price (Stage 12.2). The tool works out the discount it implies, so the
 * model never subtracts, and applies the dealership's limits: the assistant's discount limit,
 * the manager approval threshold, and the unit's floor price, which it never reveals.
 */
export const checkOffer = defineTool({
  name: 'checkOffer',
  description:
    "Check a price the customer offers for a vehicle, e.g. \"would you take $24,000?\". Never work out the discount yourself. Results: at_price (the offer is at or above the current price: no discount needed), applied (accepted: later quotes use the new price), needs_approval (a manager must approve: tell the customer you'll get the manager, then call requestHumanHandoff with reason MANAGER_APPROVAL), below_floor (refused: say you can't go that low and offer lowestPrice). Only offer a lower price through this tool, and only after frequency, term, down payment and other vehicles didn't reach the customer's target.",
  input: z.object({
    stockId: z.string().trim().min(1).max(64).describe('The vehicle id from searchInventory'),
    offerPrice: z
      .number()
      .positive()
      .max(10_000_000)
      .describe("The customer's offered price for the vehicle, in CAD, before taxes and fees"),
  }),
  handler: async ({ stockId, offerPrice }, { context, services, remember }) => {
    const [rules, vehicle] = await Promise.all([
      services.deals.rules(context),
      services.inventory.get(context, stockId),
    ]);
    if (!vehicle) throw new ToolError('VEHICLE_NOT_FOUND');
    if (vehicle.price == null) throw new ToolError('VEHICLE_HAS_NO_PRICE');
    const floor = await services.inventory.floorPrice(context, vehicle.vin);
    const listPrice = vehicle.price;
    const currentPrice = cents(listPrice - (context.appliedDiscounts?.[vehicle.id] ?? 0));
    const offer = cents(offerPrice);
    if (offer >= currentPrice)
      return { status: 'at_price' as const, stockId: vehicle.id, price: currentPrice };
    const maxDiscount = maxDiscountWithoutApproval(rules, listPrice);
    if (floor != null && offer < floor)
      return {
        status: 'below_floor' as const,
        stockId: vehicle.id,
        offerPrice: offer,
        lowestPrice: lowestAgentPrice(listPrice, maxDiscount, floor),
      };
    const discount = cents(listPrice - offer);
    if (discount > maxDiscount)
      return { status: 'needs_approval' as const, stockId: vehicle.id, offerPrice: offer };
    remember({ appliedDiscounts: { ...context.appliedDiscounts, [vehicle.id]: discount } });
    return {
      status: 'applied' as const,
      stockId: vehicle.id,
      listPrice,
      discount,
      newPrice: offer,
    };
  },
});

export const OFFER_TOOLS_LIST = [checkOffer];
