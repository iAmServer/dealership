import { describe, expect, it } from 'vitest';
import { buildDealershipSeed } from '../seed/build.js';
import { RALLYE_DEMO_NISSAN, RIVERVIEW_DEMO_MOTORS } from '../seed/dealerships.js';

const NOW = new Date('2026-10-03T12:00:00Z');
const seed = buildDealershipSeed(RALLYE_DEMO_NISSAN, NOW);

function localParts(date: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Moncton',
      weekday: 'short',
      hour: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return { weekday: parts.weekday, hour: Number(parts.hour) };
}

describe('buildDealershipSeed', () => {
  it('is deterministic for the same config and time', () => {
    expect(buildDealershipSeed(RALLYE_DEMO_NISSAN, NOW)).toEqual(seed);
  });

  it('produces the counts required by SPEC §37', () => {
    expect(seed.vehicles).toHaveLength(50);
    expect(seed.customers).toHaveLength(25);
    expect(seed.leads).toHaveLength(20);
    expect(seed.appointments).toHaveLength(30);
    expect(seed.serviceRecords).toHaveLength(30);
  });

  it('flags the dealership as a demo and uses only fictional contact details', () => {
    expect(seed.dealership.isDemo).toBe(true);
    for (const customer of seed.customers) {
      expect(customer.email).toMatch(/@example\.com$/);
      expect(customer.phone).toMatch(/^\+150655501\d{2}$/);
    }
    for (const user of seed.users) expect(user.email).toMatch(/\.example\.com$/);
  });

  it('gives every record a unique id and every vehicle a unique VIN', () => {
    const ids = Object.values(seed)
      .flatMap((value) => (Array.isArray(value) ? value : [value]))
      .map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(seed.vehicles.map((vehicle) => vehicle.vin)).size).toBe(50);
  });

  it('includes the vehicles the AI scenarios rely on', () => {
    const rogues2026 = seed.vehicles.filter((v) => v.model === 'Rogue' && v.year === 2026);
    expect(rogues2026.some((v) => v.status === 'AVAILABLE' && Number(v.price) < 45_000)).toBe(true);
    expect(rogues2026.some((v) => v.status === 'SOLD')).toBe(true);
  });

  it('includes French-speaking customers and staff', () => {
    const french = seed.customers.filter((customer) => customer.preferredLocale === 'fr-CA');
    expect(french.length).toBeGreaterThanOrEqual(8);
    expect(seed.users.some((user) => user.locale === 'fr-CA')).toBe(true);
  });

  it('books appointments on weekdays during business hours, Moncton time', () => {
    for (const appointment of seed.appointments) {
      const { weekday, hour } = localParts(new Date(appointment.startsAt));
      expect(['Sat', 'Sun']).not.toContain(weekday);
      expect(hour).toBeGreaterThanOrEqual(9);
      expect(hour).toBeLessThan(17);
    }
  });

  it('keeps every reference inside the same dealership', () => {
    const other = buildDealershipSeed(RIVERVIEW_DEMO_MOTORS, NOW);
    const otherIds = new Set(
      [...other.customers, ...other.vehicles, ...other.users, ...other.customerVehicles].map(
        (row) => row.id,
      ),
    );
    for (const lead of seed.leads) {
      expect(otherIds.has(lead.customerId)).toBe(false);
      if (lead.vehicleId) expect(otherIds.has(lead.vehicleId)).toBe(false);
    }
  });
});
