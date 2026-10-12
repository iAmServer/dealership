import { describe, expect, it, vi } from 'vitest';
import { SimulatedSertiClient } from './serti.client.js';
import { SertiDmsProvider } from './serti.provider.js';

const NOW = new Date('2026-10-13T12:00:00Z');
const VIN = 'JN8MRAB1C2D3E4F56';

describe('Serti (simulated)', () => {
  it('gives every VIN the same two to five past visits', async () => {
    const client = new SimulatedSertiClient(() => NOW);
    const first = await client.serviceHistory(VIN);
    expect(first.length).toBeGreaterThanOrEqual(2);
    expect(first.length).toBeLessThanOrEqual(5);
    expect(await client.serviceHistory(VIN)).toEqual(first);
    expect(first.every((visit) => visit.dateVisite < '2026-10-13')).toBe(true);
  });

  const calendar = () => ({
    dealershipId: 'dealer-a',
    getAppointments: vi.fn(),
    createAppointment: vi.fn(async (request: { type: string; startsAt: string }) => ({
      id: 'appt-1',
      dealershipId: 'dealer-a',
      customerId: 'c',
      status: 'SCHEDULED',
      endsAt: request.startsAt,
      ...request,
    })),
    rescheduleAppointment: vi.fn(),
    cancelAppointment: vi.fn(async () => ({ id: 'appt-1', type: 'SERVICE' })),
    recordAppointmentOutcome: vi.fn(),
    getServiceHistory: vi.fn(),
  });
  const db = {
    customerVehicle: {
      findFirst: vi.fn(async () => ({ vin: VIN, customerId: 'cust-1' })),
    },
  } as never;

  it('reads service history from Serti by VIN, newest first', async () => {
    const provider = new SertiDmsProvider(
      'dealer-a',
      new SimulatedSertiClient(() => NOW),
      calendar() as never,
      db,
    );
    const history = await provider.getServiceHistory('cv-1');
    expect(history[0]).toMatchObject({ vehicleId: 'cv-1', customerId: 'cust-1', source: 'SERTI' });
    const dates = history.map((r) => r.serviceDate);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('pushes service bookings to Serti, keyed by our appointment id; test drives stay local', async () => {
    const client = new SimulatedSertiClient(() => NOW);
    const provider = new SertiDmsProvider('dealer-a', client, calendar() as never, db);
    const startsAt = '2026-10-20T13:00:00.000Z';
    await provider.createAppointment({
      customerId: 'c',
      type: 'SERVICE',
      startsAt,
      customerVehicleId: 'cv-1',
    });
    expect(client.booking('appt-1')).toMatchObject({
      debut: startsAt,
      niv: VIN,
      noRendezVous: 'SRT-000001',
    });
    const local = new SimulatedSertiClient(() => NOW);
    await new SertiDmsProvider('dealer-a', local, calendar() as never, db).createAppointment({
      customerId: 'c',
      type: 'TEST_DRIVE',
      startsAt,
    });
    expect(local.booking('appt-1')).toBeUndefined();
  });

  it('cancels our booking when Serti refuses it', async () => {
    const client = new SimulatedSertiClient(() => NOW);
    client.book = async () => {
      throw new Error('down');
    };
    const cal = calendar();
    const provider = new SertiDmsProvider('dealer-a', client, cal as never, db);
    await expect(
      provider.createAppointment({
        customerId: 'c',
        type: 'SERVICE',
        startsAt: '2026-10-20T13:00:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    expect(cal.cancelAppointment).toHaveBeenCalledWith('appt-1', expect.any(String));
  });
});
