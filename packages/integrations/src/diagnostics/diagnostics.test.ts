import { describe, expect, it } from 'vitest';
import {
  DIAGNOSTIC_PROFILES,
  MockVehicleDiagnosticsProvider,
} from './mock-vehicle-diagnostics.provider.js';

describe('MockVehicleDiagnosticsProvider', () => {
  it('serves explicit fixtures', async () => {
    const provider = new MockVehicleDiagnosticsProvider({
      'cv-1': DIAGNOSTIC_PROFILES['worn-brakes'],
    });
    expect(await provider.getDiagnosticCodes('cv-1')).toEqual([
      expect.objectContaining({ code: 'C1A50', system: 'CHASSIS', active: true }),
    ]);
    expect(await provider.getVehicleData('cv-1')).toMatchObject({
      customerVehicleId: 'cv-1',
      brakePadMm: { front: 2 },
    });
  });

  it('gives every other vehicle a stable profile, and a mix of profiles across vehicles', async () => {
    const provider = new MockVehicleDiagnosticsProvider();
    const codes = async (id: string) => (await provider.getDiagnosticCodes(id)).map((c) => c.code);
    expect(await codes('cv-abc')).toEqual(await codes('cv-abc'));
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) seen.add((await codes(`cv-${i}`)).join(',') || 'none');
    expect(seen.size).toBe(4);
  });

  it('returns copies, so callers cannot change the fixtures', async () => {
    const provider = new MockVehicleDiagnosticsProvider();
    const data = await provider.getVehicleData('cv-x');
    data.brakePadMm!.front = 0;
    expect((await provider.getVehicleData('cv-x')).brakePadMm!.front).not.toBe(0);
  });
});
