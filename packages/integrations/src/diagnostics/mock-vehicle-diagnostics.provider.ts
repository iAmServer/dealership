import type { DiagnosticCode, VehicleDiagnosticData } from '@dealership/types';
import type { VehicleDiagnosticsProvider } from './vehicle-diagnostics-provider.js';

/** One fictional vehicle's readings. */
export interface DiagnosticsFixture {
  codes: DiagnosticCode[];
  data: Omit<VehicleDiagnosticData, 'customerVehicleId'>;
}

const CAPTURED_AT = '2026-01-15T14:00:00.000Z';
const HEALTHY: DiagnosticsFixture['data'] = {
  capturedAt: CAPTURED_AT,
  batteryVoltage: 12.6,
  coolantTemperatureC: 90,
  oilLifePercent: 64,
  tirePressureKpa: { frontLeft: 240, frontRight: 240, rearLeft: 235, rearRight: 236 },
  brakePadMm: { front: 8, rear: 7 },
};

/** The profiles a vehicle can get, so demos show a mix of healthy and problem vehicles. */
export const DIAGNOSTIC_PROFILES: Record<
  'healthy' | 'worn-brakes' | 'misfire' | 'low-tire',
  DiagnosticsFixture
> = {
  healthy: { codes: [], data: HEALTHY },
  'worn-brakes': {
    codes: [
      {
        code: 'C1A50',
        system: 'CHASSIS',
        description: 'Brake pad wear sensor: front pads at service limit',
        severity: 'WARNING',
        active: true,
        detectedAt: CAPTURED_AT,
      },
    ],
    data: { ...HEALTHY, brakePadMm: { front: 2, rear: 6 } },
  },
  misfire: {
    codes: [
      {
        code: 'P0301',
        system: 'POWERTRAIN',
        description: 'Cylinder 1 misfire detected',
        severity: 'CRITICAL',
        active: true,
        detectedAt: CAPTURED_AT,
      },
    ],
    data: { ...HEALTHY, oilLifePercent: 18 },
  },
  'low-tire': {
    codes: [
      {
        code: 'C0750',
        system: 'CHASSIS',
        description: 'Tire pressure low: left front',
        severity: 'WARNING',
        active: true,
        detectedAt: CAPTURED_AT,
      },
    ],
    data: { ...HEALTHY, tirePressureKpa: { ...HEALTHY.tirePressureKpa, frontLeft: 170 } },
  },
};

const PROFILE_ORDER = Object.keys(DIAGNOSTIC_PROFILES) as (keyof typeof DIAGNOSTIC_PROFILES)[];

/** A stable small hash, so a vehicle always gets the same profile. */
function profileFor(customerVehicleId: string): DiagnosticsFixture {
  let hash = 0;
  for (const char of customerVehicleId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return DIAGNOSTIC_PROFILES[PROFILE_ORDER[hash % PROFILE_ORDER.length]!];
}

/**
 * Fictional diagnostics for development and tests (SPEC §15): explicit fixtures
 * by vehicle id, otherwise a profile picked deterministically from the id.
 */
export class MockVehicleDiagnosticsProvider implements VehicleDiagnosticsProvider {
  constructor(private readonly fixtures: Record<string, DiagnosticsFixture> = {}) {}

  async getDiagnosticCodes(customerVehicleId: string): Promise<DiagnosticCode[]> {
    return this.fixture(customerVehicleId).codes.map((code) => ({ ...code }));
  }

  async getVehicleData(customerVehicleId: string): Promise<VehicleDiagnosticData> {
    return { customerVehicleId, ...structuredClone(this.fixture(customerVehicleId).data) };
  }

  private fixture(customerVehicleId: string): DiagnosticsFixture {
    return this.fixtures[customerVehicleId] ?? profileFor(customerVehicleId);
  }
}
