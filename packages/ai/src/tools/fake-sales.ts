import {
  addDays,
  appointmentSetPath,
  canTransitionLead,
  classifyConsentReply,
  creditConsentStatement,
  dealAgreedPath,
  maskDestination,
  zonedParts,
  zonedTime,
} from '@dealership/config';
import type {
  ClosingSettings,
  CreditCheckChannel,
  CreditCheckStatus,
  LeadStatus,
  ProtectionProduct,
  ToolContext,
} from '@dealership/types';
import { ToolError } from './define-tool.js';
import { SCENARIO_VEHICLES } from './fake-inventory.js';
import type {
  BookedAppointment,
  CapturedLead,
  DealDraft,
  LocalSlot,
  ServiceHistoryEntry,
  ServiceRequestCapture,
  ToolServices,
} from './services.js';

/** Marie's completed service work, newest first. */
export const MARIE_HISTORY: ServiceHistoryEntry[] = [
  {
    serviceDate: '2026-05-02',
    vehicle: '2019 Nissan Rogue',
    mileageKm: 88000,
    description: 'Oil change and tire rotation',
  },
  {
    serviceDate: '2025-11-14',
    vehicle: '2019 Nissan Rogue',
    mileageKm: 80500,
    description: 'Winter tire installation',
  },
];

interface FakeCustomer {
  id: string;
  dealershipId: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
}

interface FakeLead {
  id: string;
  dealershipId: string;
  customerId: string;
  status: LeadStatus;
  vehicleId?: string;
  notes: string[];
}

/** What the fake CRM holds, so tests can check what the tools wrote. */
export interface FakeSalesStore {
  customers: FakeCustomer[];
  leads: FakeLead[];
  appointments: (BookedAppointment & {
    customerId: string;
    leadId?: string;
    serviceRequestId?: string;
  })[];
  serviceRequests: (ServiceRequestCapture & {
    id: string;
    dealershipId: string;
    customerId: string;
    conversationId?: string;
    status: 'OPEN';
  })[];
  closingSettings: ClosingSettings;
  products: ProtectionProduct[];
  deals: (DealDraft & { id: string; leadId: string; status: 'AGREED' | 'CANCELLED' })[];
  creditChecks: {
    id: string;
    conversationId?: string;
    channel: CreditCheckChannel;
    statement: string;
    status: CreditCheckStatus;
    customerReply?: string;
    sent: boolean;
  }[];
}

/** The scenarios' dealership: paint protection and delivery, and an online credit application. */
export const DIAMOND_KOTE: ProtectionProduct = {
  id: 'prod-kote',
  name: 'Diamond Kote paint protection',
  description: 'Lifetime paint and interior protection',
  price: 899,
  active: true,
  sortOrder: 0,
};
export const SOUND_SHIELD: ProtectionProduct = {
  id: 'prod-shield',
  name: 'Sound Shield',
  description: 'Cabin noise reduction',
  price: 499,
  active: true,
  sortOrder: 1,
};

const OPEN = (lead: FakeLead) => lead.status !== 'WON' && lead.status !== 'LOST';
/** The scenarios' dealership is in Moncton. */
const TIME_ZONE = 'America/Moncton';
const SLOT_TIMES = [10 * 60, 14 * 60];

function localSlots(date: string, days: number): LocalSlot[] {
  return Array.from({ length: days }, (_, day) => addDays(date, day)).flatMap((localDate) =>
    SLOT_TIMES.map((minutes) => {
      const startsAt = zonedTime(localDate, minutes, TIME_ZONE);
      const { time, weekday } = zonedParts(startsAt, TIME_ZONE);
      return { startsAt: startsAt.toISOString(), localDate, localTime: time, weekday };
    }),
  );
}

/**
 * An in-memory CRM and calendar for scenario tests: one returning customer
 * (marie@example.com) in `dealer-a`, two slots a day, and the scenario vehicles.
 */
export function fakeSales(): Pick<
  ToolServices,
  'customers' | 'leads' | 'appointments' | 'service' | 'closing'
> & {
  store: FakeSalesStore;
} {
  const store: FakeSalesStore = {
    customers: [
      {
        id: 'cust-marie',
        dealershipId: 'dealer-a',
        firstName: 'Marie',
        lastName: 'Leblanc',
        email: 'marie@example.com',
        phone: '+15065550111',
      },
    ],
    leads: [],
    appointments: [],
    serviceRequests: [],
    closingSettings: {
      creditApplicationUrl: 'https://apply.example/rallye',
      deliveryEnabled: true,
      deliveryFee: 299,
      deliveryArea: 'Within 100 km of Moncton',
    },
    products: [DIAMOND_KOTE, SOUND_SHIELD, { ...SOUND_SHIELD, id: 'prod-retired', active: false }],
    deals: [],
    creditChecks: [],
  };
  const byContact = (dealershipId: string, contact: { email?: string; phone?: string }) =>
    store.customers.find(
      (c) =>
        c.dealershipId === dealershipId &&
        ((contact.email && c.email === contact.email) ||
          (contact.phone && c.phone === contact.phone)),
    );
  const openLead = (context: ToolContext) =>
    store.leads.find(
      (lead) =>
        lead.dealershipId === context.dealershipId &&
        OPEN(lead) &&
        (lead.id === context.leadId || lead.customerId === context.customerId),
    );
  /** The conversation's customer, else the one with this contact, else a new one. */
  const resolveCustomer = (
    context: ToolContext,
    person: { firstName?: string; lastName?: string; email?: string; phone?: string },
  ): FakeCustomer => {
    const found =
      store.customers.find(
        (c) => c.id === context.customerId && c.dealershipId === context.dealershipId,
      ) ?? byContact(context.dealershipId, person);
    if (found) return found;
    const customer = {
      id: `cust-${store.customers.length + 1}`,
      dealershipId: context.dealershipId,
      firstName: person.firstName ?? '',
      lastName: person.lastName ?? '',
      email: person.email,
      phone: person.phone,
    };
    store.customers.push(customer);
    return customer;
  };
  const captured = (lead: FakeLead, created: boolean): CapturedLead => ({
    leadId: lead.id,
    customerId: lead.customerId,
    status: lead.status,
    created,
  });
  const setStatus = (lead: FakeLead, status: LeadStatus) => {
    if (status === lead.status) return;
    if (!canTransitionLead(lead.status, status)) throw new ToolError('LEAD_INVALID_TRANSITION');
    lead.status = status;
  };

  return {
    store,
    customers: {
      identify: async ({ dealershipId }, contact) => {
        const customer = byContact(dealershipId, contact);
        return customer ? { customerId: customer.id } : null;
      },
    },
    leads: {
      capture: async (context, { vehicleId, notes, ...person }) => {
        const customer = resolveCustomer(context, person);
        const existing = openLead({ ...context, customerId: customer.id });
        if (existing) {
          existing.vehicleId = vehicleId ?? existing.vehicleId;
          if (notes) existing.notes.push(notes);
          return captured(existing, false);
        }
        const lead: FakeLead = {
          id: `lead-${store.leads.length + 1}`,
          dealershipId: context.dealershipId,
          customerId: customer.id,
          status: 'NEW',
          vehicleId,
          notes: notes ? [notes] : [],
        };
        store.leads.push(lead);
        return captured(lead, true);
      },
      update: async (context, { status, vehicleId, note }) => {
        const lead = openLead(context);
        if (!lead) return null;
        if (status) setStatus(lead, status);
        if (vehicleId) lead.vehicleId = vehicleId;
        if (note) lead.notes.push(note);
        return captured(lead, false);
      },
    },
    appointments: {
      availability: async (_context, { date, days }) =>
        localSlots(date, days).filter(
          (slot) => !store.appointments.some((a) => a.startsAt === slot.startsAt),
        ),
      book: async (context, { type, startsAt, vehicleId }) => {
        const slot = localSlots(startsAt.slice(0, 10), 2).find((s) => s.startsAt === startsAt);
        if (!slot || store.appointments.some((a) => a.startsAt === startsAt))
          throw new ToolError('SLOT_UNAVAILABLE');
        if (vehicleId) {
          const vehicle = SCENARIO_VEHICLES.find((v) => v.id === vehicleId);
          if (!vehicle) throw new ToolError('VEHICLE_NOT_FOUND');
          if (type === 'TEST_DRIVE' && vehicle.status !== 'AVAILABLE')
            throw new ToolError('VEHICLE_NOT_AVAILABLE');
        }
        const lead = openLead(context);
        if (type !== 'SERVICE' && lead && appointmentSetPath(lead.status))
          lead.status = 'APPOINTMENT_SET';
        const appointment = {
          ...slot,
          appointmentId: `appt-${store.appointments.length + 1}`,
          type,
          status: 'SCHEDULED' as const,
          vehicleId,
          customerId: context.customerId!,
          leadId: type === 'SERVICE' ? undefined : lead?.id,
          serviceRequestId: type === 'SERVICE' ? context.serviceRequestId : undefined,
        };
        store.appointments.push(appointment);
        const { customerId: _c, leadId: _l, serviceRequestId: _s, ...booked } = appointment;
        return booked;
      },
    },
    closing: {
      options: async () => ({
        settings: store.closingSettings,
        products: store.products.filter((p) => p.active),
      }),
      recordDeal: async (context, deal) => {
        const lead = openLead(context);
        if (!lead) throw new ToolError('NO_LEAD');
        const path = dealAgreedPath(lead.status);
        if (!path) throw new ToolError('LEAD_INVALID_TRANSITION');
        for (const step of path) setStatus(lead, step);
        for (const earlier of store.deals.filter((d) => d.leadId === lead.id))
          earlier.status = 'CANCELLED';
        const id = `deal-${store.deals.length + 1}`;
        store.deals.push({ ...deal, id, leadId: lead.id, status: 'AGREED' });
        return { dealId: id, leadId: lead.id, leadStatus: lead.status };
      },
      requestCreditCheck: async (context, channel) => {
        if (!store.closingSettings.creditApplicationUrl)
          throw new ToolError('CREDIT_APPLICATION_NOT_CONFIGURED');
        const lead = openLead(context);
        if (!lead) throw new ToolError('NO_LEAD');
        const customer = store.customers.find((c) => c.id === lead.customerId)!;
        const address = channel === 'EMAIL' ? customer.email : customer.phone;
        if (!address) throw new ToolError('CONTACT_REQUIRED');
        const destination = maskDestination(channel, address);
        const statement = creditConsentStatement(context.locale, {
          dealership: 'Rallye Demo Nissan',
          destination,
        });
        store.creditChecks.push({
          id: `credit-${store.creditChecks.length + 1}`,
          conversationId: context.conversationId,
          channel,
          statement,
          status: 'PENDING',
          sent: false,
        });
        return { statement, destination };
      },
      confirmCreditConsent: async (context) => {
        const request = store.creditChecks
          .filter((c) => c.conversationId === context.conversationId && c.status === 'PENDING')
          .at(-1);
        if (!request) throw new ToolError('NO_PENDING_REQUEST');
        const reply = classifyConsentReply(context.customerSaid ?? '');
        if (reply === 'unclear') return { status: 'unclear', channel: request.channel };
        request.customerReply = context.customerSaid;
        request.status = reply === 'yes' ? 'CONSENTED' : 'DECLINED';
        request.sent = reply === 'yes';
        return { status: reply === 'yes' ? 'sent' : 'declined', channel: request.channel };
      },
    },
    service: {
      history: async ({ customerId }) => (customerId === 'cust-marie' ? MARIE_HISTORY : []),
      createRequest: async (context, { firstName, lastName, email, phone, ...request }) => {
        const customer = resolveCustomer(context, { firstName, lastName, email, phone });
        const open = store.serviceRequests.find(
          (r) =>
            r.dealershipId === context.dealershipId &&
            r.customerId === customer.id &&
            (r.id === context.serviceRequestId ||
              (context.conversationId !== undefined &&
                r.conversationId === context.conversationId)),
        );
        if (open) {
          Object.assign(open, request);
          return {
            serviceRequestId: open.id,
            customerId: customer.id,
            status: 'OPEN',
            created: false,
          };
        }
        const created = {
          ...request,
          id: `sr-${store.serviceRequests.length + 1}`,
          dealershipId: context.dealershipId,
          customerId: customer.id,
          conversationId: context.conversationId,
          status: 'OPEN' as const,
        };
        store.serviceRequests.push(created);
        return {
          serviceRequestId: created.id,
          customerId: customer.id,
          status: 'OPEN',
          created: true,
        };
      },
    },
  };
}
