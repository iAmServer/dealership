import type { DiagnosticCode, VehicleDiagnosticData } from '@dealership/types';

/**
 * A source of diagnostic data for customer vehicles (SPEC §15): OBD-II dongles,
 * OEM telematics or a dealership diagnostic platform. The caller has already
 * checked that the vehicle belongs to the dealership and customer. The AI may
 * explain this data; it never replaces a technician's diagnosis.
 */
export interface VehicleDiagnosticsProvider {
  getDiagnosticCodes(customerVehicleId: string): Promise<DiagnosticCode[]>;
  getVehicleData(customerVehicleId: string): Promise<VehicleDiagnosticData>;
}
