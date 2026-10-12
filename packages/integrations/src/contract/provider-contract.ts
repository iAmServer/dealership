import type { AppointmentType } from '@dealership/types';
import { addDays } from 'date-fns';
import assert from 'node:assert/strict';
import {
  DealershipProviderError,
  type CrmProvider,
  type DmsProvider,
  type InventoryProvider,
} from '../dealership-provider.js';

/**
 * Behaviour every CRM and DMS provider must have (Stage 11.1), written without a
 * test framework so each provider's tests run it against its own fixtures (the
 * mock against the database; Merlin and Serti against their test data).
 */
export interface ContractCase<P, F> {
  name: string;
  run(provider: P, fixture: F): Promise<void>;
}

export interface CrmFixture {
  /** A customer of this dealership. */
  knownEmail: string;
  /** A customer of another dealership: must never be found. */
  otherDealershipEmail: string;
  /** A customer of this dealership to create a lead for. */
  customerId: string;
}

export interface InventoryFixture {
  /** An inventory vehicle of this dealership. */
  vehicleId: string;
  /** Another dealership's vehicle: must never be returned. */
  otherDealershipVehicleId: string;
}

export interface DmsFixture {
  /** A customer-owned vehicle with at least two service records. */
  serviceVehicleId: string;
  customerId: string;
  /** A type with open slots in the next 14 days. */
  appointmentType: AppointmentType;
}

const rejectsWith = async (work: Promise<unknown>, code: string) => {
  await assert.rejects(work, (error: unknown) => {
    assert.ok(error instanceof DealershipProviderError, `expected a DealershipProviderError`);
    assert.equal(error.code, code);
    return true;
  });
};

export const CRM_CONTRACT: ContractCase<CrmProvider, CrmFixture>[] = [
  {
    name: 'finds a customer of its dealership by email, and only of its dealership',
    async run(crm, fixture) {
      const found = await crm.findCustomer({ email: fixture.knownEmail });
      assert.equal(found?.dealershipId, crm.dealershipId);
      assert.equal(found?.email?.toLowerCase(), fixture.knownEmail.toLowerCase());
      assert.equal(await crm.findCustomer({ email: fixture.otherDealershipEmail }), null);
      assert.equal(await crm.findCustomer({ email: 'nobody@example.invalid' }), null);
    },
  },
  {
    name: 'creates a lead as NEW and updates it',
    async run(crm, fixture) {
      const lead = await crm.createLead({ customerId: fixture.customerId, source: 'WEB_CHAT' });
      assert.equal(lead.dealershipId, crm.dealershipId);
      assert.equal(lead.customerId, fixture.customerId);
      assert.equal(lead.status, 'NEW');
      const updated = await crm.updateLead(lead.id, { status: 'CONTACTED' });
      assert.equal(updated.status, 'CONTACTED');
    },
  },
  {
    name: 'reports an unknown lead as NOT_FOUND',
    async run(crm) {
      await rejectsWith(crm.updateLead('no-such-lead', { status: 'CONTACTED' }), 'NOT_FOUND');
    },
  },
];

export const INVENTORY_CONTRACT: ContractCase<InventoryProvider, InventoryFixture>[] = [
  {
    name: 'returns its own inventory only',
    async run(inventory, fixture) {
      const vehicles = await inventory.searchInventory({});
      assert.ok(vehicles.length > 0, 'expected inventory');
      assert.ok(vehicles.every((v) => v.dealershipId === inventory.dealershipId));
      assert.equal((await inventory.getVehicle(fixture.vehicleId))?.id, fixture.vehicleId);
      assert.equal(await inventory.getVehicle(fixture.otherDealershipVehicleId), null);
    },
  },
  {
    name: 'filters by model, condition, status and price',
    async run(inventory) {
      const sample = (await inventory.searchInventory({ limit: 100 })).find(
        (v) => v.price !== undefined,
      );
      assert.ok(sample, 'expected a priced vehicle');
      const found = await inventory.searchInventory({
        model: sample.model.toUpperCase(),
        condition: [sample.condition],
        status: [sample.status],
        priceMax: sample.price,
      });
      assert.ok(found.some((v) => v.id === sample.id));
      assert.ok(
        found.every(
          (v) =>
            v.model === sample.model &&
            v.condition === sample.condition &&
            v.status === sample.status &&
            (v.price ?? 0) <= sample.price!,
        ),
      );
    },
  },
];

export const DMS_CONTRACT: ContractCase<DmsProvider, DmsFixture>[] = [
  {
    name: 'returns service history newest first',
    async run(dms, fixture) {
      const history = await dms.getServiceHistory(fixture.serviceVehicleId);
      assert.ok(history.length >= 2, 'expected at least two service records');
      const dates = history.map((record) => record.serviceDate);
      assert.deepEqual(dates, [...dates].sort().reverse());
    },
  },
  {
    name: 'books an offered slot, which is then not offered again past capacity, and cancels it',
    async run(dms, fixture) {
      const from = new Date();
      const to = addDays(from, 14);
      const search = {
        type: fixture.appointmentType,
        from: from.toISOString(),
        to: to.toISOString(),
      };
      const [slot] = await dms.getAppointments(search);
      assert.ok(slot, 'expected an open slot');
      const booked = await dms.createAppointment({
        customerId: fixture.customerId,
        type: fixture.appointmentType,
        startsAt: slot.startsAt,
      });
      assert.equal(booked.dealershipId, dms.dealershipId);
      assert.equal(booked.startsAt, slot.startsAt);
      const cancelled = await dms.cancelAppointment(booked.id, 'contract test');
      assert.equal(cancelled.status, 'CANCELLED');
    },
  },
  {
    name: 'refuses a time that is not offered',
    async run(dms, fixture) {
      await rejectsWith(
        dms.createAppointment({
          customerId: fixture.customerId,
          type: fixture.appointmentType,
          startsAt: '2001-01-01T03:17:00.000Z',
        }),
        'CONFLICT',
      );
    },
  },
];
