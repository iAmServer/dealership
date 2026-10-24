import type { ToolResult } from '@dealership/types';
import { format, parse } from 'date-fns';
import { MAX_SPOKEN_OPTIONS } from './views.js';

/** Ends every spoken payment quote (ADR-0011). Added here, never left to the model. */
export const SPOKEN_DISCLOSURE = "That's an estimate, subject to credit approval.";

type Data = Record<string, unknown>;
const isData = (value: unknown): value is Data =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const num = (value: unknown) => (typeof value === 'number' ? value : undefined);
const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** "$23,998", "$275.72": how amounts are written for Orpheus (and checked against tool data). */
export function spokenMoney(amount: number): string {
  const cents = !Number.isInteger(amount);
  return `$${amount.toLocaleString('en-CA', {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

const PER: Record<string, string> = {
  weekly: 'a week',
  biweekly: 'every two weeks',
  monthly: 'a month',
};

/** Ends with one full stop, even after "a.m.". */
const sentence = (text: string) => (text.endsWith('.') ? text : `${text}.`);

/** "a, b, or c" */
function either(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')}, or ${items.at(-1)}`;
}

function vehicleName(vehicle: Data): string {
  return [num(vehicle.year), str(vehicle.make), str(vehicle.model), str(vehicle.trim)]
    .filter((part) => part !== undefined)
    .join(' ');
}

/** "the 2026 Rogue SV at $37,998" */
function vehicleWithPrice(vehicle: Data): string {
  const price = num(vehicle.price);
  return `the ${vehicleName(vehicle)}${price === undefined ? '' : ` at ${spokenMoney(price)}`}`;
}

/** "$275.72 every two weeks over 84 months at 9.99%, with $0 down" */
function paymentPhrase(quote: Data): string {
  const payment = spokenMoney(num(quote.payment) ?? 0);
  const per = PER[str(quote.frequency) ?? ''] ?? str(quote.frequency) ?? '';
  const lease = quote.product === 'lease' ? ' on a lease' : '';
  return `${payment} ${per}${lease} over ${num(quote.termMonths)} months at ${num(quote.apr)}%, with ${spokenMoney(num(quote.down) ?? 0)} down`;
}

const isQuote = (value: unknown): value is Data =>
  isData(value) && num(value.payment) !== undefined;

/** What a refused quote allows instead. */
function rejection(data: Data): string {
  const allowed = Array.isArray(data.allowed) ? data.allowed.map(String) : [];
  switch (data.code) {
    case 'FREQUENCY_NOT_ALLOWED':
      return `That payment schedule isn't available on this one. I can do ${either(allowed)}.`;
    case 'TERM_NOT_ALLOWED':
      return `That term isn't available here. I can do ${either(allowed)} months.`;
    case 'RATE_BELOW_TIER_MINIMUM':
      return `I can't quote below ${num(data.minApr)}% for that credit.`;
    case 'DOWN_PAYMENT_TOO_LOW':
      return `The minimum down payment on this one is ${spokenMoney(num(data.minimum) ?? 0)}.`;
    case 'PRICE_BELOW_ALLOWED':
      return `I can't quote below ${spokenMoney(num(data.minimum) ?? 0)} on this one.`;
    default:
      return "I can't quote it that way.";
  }
}

const MANAGER = "That's more than I can approve myself, so I'll need my manager for that.";
const lowest = (data: Data) =>
  `I can't go that low. The best I can do is ${spokenMoney(num(data.lowestPrice) ?? 0)}.`;

/** "Saturday, October 10 at 10:00 a.m.", from a slot's dealership-local date and time. */
export function spokenSlot(slot: Data): string | undefined {
  const date = str(slot.localDate);
  const time = str(slot.localTime);
  if (!date || !time) return undefined;
  const at = parse(`${date} ${time}`, 'yyyy-MM-dd HH:mm', new Date(0));
  return `${format(at, 'EEEE, MMMM d')} at ${format(at, 'h:mm aaaa')}`;
}

const APPOINTMENT: Record<string, string> = {
  TEST_DRIVE: 'a test drive',
  SALES_VISIT: 'a visit',
  SERVICE: 'a service visit',
};

const ERRORS: Record<string, string> = {
  VEHICLE_NOT_FOUND: "I can't find that vehicle.",
  VEHICLE_HAS_NO_PRICE:
    "That one doesn't have a listed price yet. I can have someone get you the number.",
  NO_COMPARABLES:
    "I don't have enough to estimate that trade. Our appraiser can take a look at it.",
  CONSENT_REQUIRED:
    'Before I save your details, is it okay for our team to contact you about this?',
};

/**
 * A short sentence for the caller, built only from the tool's result (ADR-0011):
 * the voice model says it as given. Undefined when the model should word it itself.
 */
export function speakable(result: ToolResult): string | undefined {
  if (!result.ok) return result.errorCode ? ERRORS[result.errorCode] : undefined;
  const data = result.data;
  if (!isData(data)) return undefined;
  switch (result.tool) {
    case 'calculatePayment':
      if (data.rejected === true) return rejection(data);
      if (!isQuote(data)) return undefined;
      return `${str(data.vehicle) ?? 'It'} is ${paymentPhrase(data)}. ${SPOKEN_DISCLOSURE}`;
    case 'comparePaymentOptions': {
      const quotes = [data.base, ...(Array.isArray(data.variations) ? data.variations : [])]
        .filter(isQuote)
        .slice(0, MAX_SPOKEN_OPTIONS);
      if (!quotes.length) return isData(data.base) ? rejection(data.base) : undefined;
      return `I can do ${either(quotes.map(paymentPhrase))}. ${SPOKEN_DISCLOSURE}`;
    }
    case 'checkOffer':
      switch (data.status) {
        case 'at_price':
          return `That's at our price of ${spokenMoney(num(data.price) ?? 0)}, so no discount needed.`;
        case 'applied':
          return `I can do ${spokenMoney(num(data.newPrice) ?? 0)} on that one.`;
        case 'needs_approval':
          return MANAGER;
        case 'below_floor':
          return lowest(data);
        default:
          return undefined;
      }
    case 'applyDiscount':
      switch (data.status) {
        case 'applied':
          return `I can take ${spokenMoney(num(data.discount) ?? 0)} off, which brings it to ${spokenMoney(num(data.newPrice) ?? 0)}.`;
        case 'needs_approval':
          return MANAGER;
        case 'below_floor':
          return lowest(data);
        default:
          return undefined;
      }
    case 'searchInventory': {
      const vehicles = (Array.isArray(data.vehicles) ? data.vehicles : []).filter(isData);
      const suggestions = (Array.isArray(data.suggestions) ? data.suggestions : []).filter(isData);
      const list = (items: Data[]) =>
        either(items.slice(0, MAX_SPOKEN_OPTIONS).map(vehicleWithPrice));
      if (vehicles.length) return `I have ${list(vehicles)}.`;
      if (suggestions.length)
        return `I don't have an exact match, but I do have ${list(suggestions)}.`;
      return "I don't have anything like that in stock right now.";
    }
    case 'getVehicle': {
      const mileage = num(data.mileage);
      const parts = [
        `The ${vehicleName(data)}`,
        num(data.price) === undefined ? '' : ` is ${spokenMoney(num(data.price)!)}`,
        mileage === undefined ? '' : `, with ${mileage.toLocaleString('en-CA')} km`,
        '.',
        data.availableNow === false ? " It isn't available right now." : '',
      ];
      return parts.join('');
    }
    case 'findAppointmentAvailability': {
      const slots = (Array.isArray(data.slots) ? data.slots : [])
        .filter(isData)
        .map(spokenSlot)
        .filter((slot): slot is string => !!slot)
        .slice(0, MAX_SPOKEN_OPTIONS);
      return slots.length
        ? sentence(`I have ${either(slots)}`)
        : "I don't have any open times then. Want me to check other days?";
    }
    case 'createAppointment': {
      const when = spokenSlot(data);
      if (!when) return undefined;
      return sentence(
        `You're booked for ${APPOINTMENT[str(data.type) ?? ''] ?? 'a visit'} on ${when}`,
      );
    }
    case 'createLead':
      return "Got it, I've saved your details.";
    case 'estimateTrade':
      return `Ballpark, your trade is worth ${spokenMoney(num(data.low) ?? 0)} to ${spokenMoney(num(data.high) ?? 0)}, pending inspection by our appraiser.`;
    default:
      return undefined;
  }
}
