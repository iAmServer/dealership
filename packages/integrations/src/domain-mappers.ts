/** Maps database rows to domain types. Shared by the mock provider and the API read endpoints. */
import { DEFAULT_LOCALE, isLocale } from '@dealership/config';
import type * as Db from '@dealership/database';
import type { Appointment, Customer, Lead, ServiceRecord, Vehicle } from '@dealership/types';

/** Domain types use `undefined` for "absent"; the database uses null. */
const opt = <T>(value: T | null): T | undefined => value ?? undefined;
const money = (value: Db.Prisma.Decimal | null): number | undefined =>
  value === null ? undefined : Number(value);

export function toVehicle(row: Db.Vehicle): Vehicle {
  return {
    id: row.id,
    dealershipId: row.dealershipId,
    vin: row.vin,
    stockNumber: opt(row.stockNumber),
    year: row.year,
    make: row.make,
    model: row.model,
    trim: opt(row.trim),
    bodyStyle: opt(row.bodyStyle),
    exteriorColor: opt(row.exteriorColor),
    interiorColor: opt(row.interiorColor),
    mileage: opt(row.mileage),
    condition: row.condition,
    price: money(row.price),
    msrp: money(row.msrp),
    status: row.status,
    features: row.features,
    images: row.images,
    source: row.source,
  };
}

export function toCustomer(row: Db.Customer): Customer {
  return {
    id: row.id,
    dealershipId: row.dealershipId,
    firstName: row.firstName,
    lastName: row.lastName,
    email: opt(row.email),
    phone: opt(row.phone),
    preferredLocale: isLocale(row.preferredLocale) ? row.preferredLocale : DEFAULT_LOCALE,
    source: row.source,
  };
}

export function toServiceRecord(row: Db.ServiceRecord): ServiceRecord {
  return {
    id: row.id,
    dealershipId: row.dealershipId,
    vehicleId: row.customerVehicleId,
    customerId: row.customerId,
    serviceDate: row.serviceDate.toISOString(),
    mileage: opt(row.mileage),
    description: row.description,
    workPerformed: opt(row.workPerformed),
    totalCost: money(row.totalCost),
    source: row.source,
  };
}

export function toAppointment(row: Db.Appointment): Appointment {
  return {
    id: row.id,
    dealershipId: row.dealershipId,
    customerId: row.customerId,
    type: row.type,
    status: row.status,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    vehicleId: opt(row.vehicleId),
    customerVehicleId: opt(row.customerVehicleId),
    leadId: opt(row.leadId),
    assignedUserId: opt(row.assignedUserId),
    notes: opt(row.notes),
  };
}

export function toLead(row: Db.Lead): Lead {
  return {
    id: row.id,
    dealershipId: row.dealershipId,
    customerId: row.customerId,
    vehicleId: opt(row.vehicleId),
    assignedUserId: opt(row.assignedUserId),
    status: row.status,
    source: row.source,
    notes: opt(row.notes),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
