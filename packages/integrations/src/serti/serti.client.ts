import { format, subDays } from 'date-fns';

/**
 * A repair order line of a vehicle's service history, as Serti returns it. The
 * field names are our placeholder until Serti's documentation is available: only
 * this file and the mapper in `serti.provider.ts` change for the real API.
 */
export interface SertiServiceVisit {
  /** Repair order number. */
  noRO: string;
  /** VIN. */
  niv: string;
  /** `YYYY-MM-DD`. */
  dateVisite: string;
  kilometrage?: number | null;
  description: string;
  travauxEffectues?: string | null;
  total?: number | null;
}

/** A service appointment pushed to Serti, keyed by our appointment id. */
export interface SertiBookingRequest {
  referenceExterne: string;
  /** ISO instant. */
  debut: string;
  niv?: string;
  description?: string;
}

/** What the DMS provider needs from Serti. */
export interface SertiClient {
  serviceHistory(niv: string): Promise<SertiServiceVisit[]>;
  book(request: SertiBookingRequest): Promise<{ noRendezVous: string }>;
  move(referenceExterne: string, debut: string): Promise<void>;
  cancel(referenceExterne: string): Promise<void>;
  ping(): Promise<void>;
}

const SERVICES = [
  {
    description: 'Oil and filter change',
    work: 'Synthetic 0W-20 oil, filter, multi-point inspection',
    total: 89.95,
  },
  {
    description: 'Tire rotation and inspection',
    work: 'Rotated tires, set pressures, checked tread depth',
    total: 39.95,
  },
  { description: 'Front brake pads', work: 'Replaced front pads, resurfaced rotors', total: 349.5 },
  { description: 'Seasonal tire change', work: 'Mounted winter tires, balanced', total: 119.95 },
  { description: 'Cabin air filter', work: 'Replaced cabin air filter', total: 64.95 },
  {
    description: 'Battery replacement',
    work: 'Tested charging system, replaced 12V battery',
    total: 229.95,
  },
  { description: 'Wheel alignment', work: 'Four-wheel alignment', total: 149.95 },
  { description: 'Recall campaign', work: 'Performed manufacturer recall, no charge', total: 0 },
];

/** A small deterministic number generator, so a VIN always gets the same history. */
function seeded(text: string) {
  let state =
    [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
  return (max: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % max;
  };
}

/**
 * Serti simulated with test data (no network): every VIN gets two to five past
 * visits, the same ones each time; bookings are kept in memory. Stands in for the
 * real client until Serti's API documentation and access exist.
 */
export class SimulatedSertiClient implements SertiClient {
  private readonly bookings = new Map<string, SertiBookingRequest & { noRendezVous: string }>();
  private next = 1;

  constructor(private readonly now: () => Date = () => new Date()) {}

  async serviceHistory(niv: string): Promise<SertiServiceVisit[]> {
    const random = seeded(niv);
    const visits: SertiServiceVisit[] = [];
    let daysAgo = 20 + random(60);
    let km = 60_000 + random(60_000);
    for (let i = 0, count = 2 + random(4); i < count; i++) {
      const service = SERVICES[random(SERVICES.length)]!;
      visits.push({
        noRO: `RO-${niv.slice(-6)}-${i + 1}`,
        niv,
        dateVisite: format(subDays(this.now(), daysAgo), 'yyyy-MM-dd'),
        kilometrage: km,
        description: service.description,
        travauxEffectues: service.work,
        total: service.total,
      });
      daysAgo += 120 + random(150);
      km -= 6_000 + random(6_000);
    }
    return visits;
  }

  async book(request: SertiBookingRequest): Promise<{ noRendezVous: string }> {
    const noRendezVous = `SRT-${String(this.next++).padStart(6, '0')}`;
    this.bookings.set(request.referenceExterne, { ...request, noRendezVous });
    return { noRendezVous };
  }

  async move(referenceExterne: string, debut: string): Promise<void> {
    const booking = this.bookings.get(referenceExterne);
    if (booking) this.bookings.set(referenceExterne, { ...booking, debut });
  }

  async cancel(referenceExterne: string): Promise<void> {
    this.bookings.delete(referenceExterne);
  }

  async ping(): Promise<void> {}

  /** For tests: what was pushed to the simulated Serti. */
  booking(referenceExterne: string) {
    return this.bookings.get(referenceExterne);
  }
}
