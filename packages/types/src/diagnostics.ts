/** A stored trouble code (OBD-II or OEM), as a diagnostics source reports it (SPEC §15). */
export interface DiagnosticCode {
  /** e.g. `P0301`, `C1234`. */
  code: string;
  system: 'POWERTRAIN' | 'CHASSIS' | 'BODY' | 'NETWORK';
  /** The source's own description, in English. */
  description: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  /** Still present (true) or stored from an earlier event. */
  active: boolean;
  detectedAt: string;
}

/** Latest readings for a customer vehicle. Every field is optional: sources differ. */
export interface VehicleDiagnosticData {
  customerVehicleId: string;
  capturedAt: string;
  odometerKm?: number;
  batteryVoltage?: number;
  coolantTemperatureC?: number;
  oilLifePercent?: number;
  /** kPa per wheel. */
  tirePressureKpa?: {
    frontLeft?: number;
    frontRight?: number;
    rearLeft?: number;
    rearRight?: number;
  };
  /** Remaining pad thickness, mm. */
  brakePadMm?: { front?: number; rear?: number };
}
