import type {
  Appointment,
  AppointmentSlot,
  Customer,
  Lead,
  ServiceRecord,
  Vehicle,
} from '@dealership/types';
import { DealershipProviderError, type DealershipProvider } from '../dealership-provider.js';
import type { KeyloopClient } from './keyloop.client.js';

/**
 * Keyloop-backed provider (Phase 10). Exists now so the application depends
 * only on `DealershipProvider` and switching a dealership to Keyloop later needs
 * no changes to services, tools or agents. Every method throws until then.
 */
export class KeyloopDealershipProvider implements DealershipProvider {
  constructor(
    readonly client: KeyloopClient,
    readonly dealershipId: string,
  ) {}

  searchInventory(): Promise<Vehicle[]> {
    return this.notImplemented('searchInventory');
  }

  getVehicle(): Promise<Vehicle | null> {
    return this.notImplemented('getVehicle');
  }

  findCustomer(): Promise<Customer | null> {
    return this.notImplemented('findCustomer');
  }

  getServiceHistory(): Promise<ServiceRecord[]> {
    return this.notImplemented('getServiceHistory');
  }

  getAppointments(): Promise<AppointmentSlot[]> {
    return this.notImplemented('getAppointments');
  }

  createAppointment(): Promise<Appointment> {
    return this.notImplemented('createAppointment');
  }

  rescheduleAppointment(): Promise<Appointment> {
    return this.notImplemented('rescheduleAppointment');
  }

  cancelAppointment(): Promise<Appointment> {
    return this.notImplemented('cancelAppointment');
  }

  recordAppointmentOutcome(): Promise<Appointment> {
    return this.notImplemented('recordAppointmentOutcome');
  }

  createLead(): Promise<Lead> {
    return this.notImplemented('createLead');
  }

  updateLead(): Promise<Lead> {
    return this.notImplemented('updateLead');
  }

  testConnection(): Promise<void> {
    return this.notImplemented('testConnection');
  }

  private notImplemented(method: string): Promise<never> {
    return Promise.reject(
      new DealershipProviderError('NOT_IMPLEMENTED', `Keyloop ${method} is not implemented yet`),
    );
  }
}
