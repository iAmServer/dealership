import { describe, expect, it } from 'vitest';
import { canRecordAppointmentOutcome } from './appointments.js';

describe('appointment outcomes', () => {
  it('confirms or closes active appointments, and never reopens a final one', () => {
    expect(canRecordAppointmentOutcome('SCHEDULED', 'CONFIRMED')).toBe(true);
    expect(canRecordAppointmentOutcome('CONFIRMED', 'NO_SHOW')).toBe(true);
    expect(canRecordAppointmentOutcome('CONFIRMED', 'CONFIRMED')).toBe(false);
    expect(canRecordAppointmentOutcome('COMPLETED', 'NO_SHOW')).toBe(false);
    expect(canRecordAppointmentOutcome('CANCELLED', 'COMPLETED')).toBe(false);
  });
});
