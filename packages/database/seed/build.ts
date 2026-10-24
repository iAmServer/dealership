import { addMinutes } from 'date-fns';
import { fakerEN_CA, fakerFR_CA, type Faker } from '@faker-js/faker';
import type {
  AppointmentStatus,
  LeadSource,
  LeadStatus,
  Prisma,
  UserRole,
  VehicleStatus,
} from '../src/index.js';
import { COLOURS, INTERIORS, NISSAN_MODELS, NISSAN_WMI, USED_OTHER_MAKES } from './catalog.js';
import { businessDayOffset, fakeVin, fictionalPhone, localTime, seedId } from './util.js';

export interface SeedUser {
  role: UserRole;
  firstName: string;
  lastName: string;
  emailLocalPart: string;
  locale: 'en' | 'fr-CA';
}

export interface DealershipSeedConfig {
  key: string;
  fakerSeed: number;
  dealership: Omit<Prisma.DealershipCreateInput, 'id'>;
  emailDomain: string;
  stockPrefix: string;
  /** Offset into the fictional 555-01xx range so dealerships don't share numbers. */
  phoneOffset: number;
  users: SeedUser[];
  counts: {
    vehicles: number;
    customers: number;
    leads: number;
    appointments: number;
    serviceRecords: number;
  };
}

export interface DealershipSeed {
  dealership: Prisma.DealershipCreateInput & { id: string };
  users: (Omit<Prisma.UserUncheckedCreateInput, 'passwordHash'> & { id: string })[];
  vehicles: (Prisma.VehicleUncheckedCreateInput & { id: string })[];
  customers: (Prisma.CustomerUncheckedCreateInput & { id: string })[];
  customerVehicles: (Prisma.CustomerVehicleUncheckedCreateInput & { id: string })[];
  serviceRecords: (Prisma.ServiceRecordUncheckedCreateInput & { id: string })[];
  leads: (Prisma.LeadUncheckedCreateInput & { id: string })[];
  appointments: (Prisma.AppointmentUncheckedCreateInput & { id: string })[];
}

const SERVICE_JOBS = [
  { description: 'Oil and filter change', cost: 89.95 },
  { description: 'Tire rotation', cost: 39.95 },
  { description: 'Seasonal tire changeover (summer to winter)', cost: 79.95 },
  { description: 'Seasonal tire changeover (winter to summer)', cost: 79.95 },
  { description: 'Multi-point inspection', cost: 0 },
  { description: 'Brake inspection and pad replacement (front)', cost: 389.5 },
  { description: 'Battery test and replacement', cost: 249.0 },
  { description: 'Cabin air filter replacement', cost: 59.95 },
  { description: 'Four-wheel alignment', cost: 149.95 },
  { description: 'CVT fluid service', cost: 219.0 },
];

const NOTES = [
  'Interested in financing options.',
  'Has a trade-in to discuss.',
  'Prefers to be contacted by email.',
  'Comparing with a competitor quote.',
  'Wants to test drive this weekend.',
  null,
];

function asciiSlug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function buildVehicles(faker: Faker, config: DealershipSeedConfig, dealershipId: string) {
  const total = config.counts.vehicles;
  const newCount = Math.round(total * 0.7);
  const certifiedCount = Math.round(total * 0.1);

  return Array.from({ length: total }, (_, index) => {
    const id = seedId(config.key, 'vehicle', index);
    const stockNumber = `${config.stockPrefix}${String(index + 1).padStart(4, '0')}`;
    const common = {
      id,
      dealershipId,
      stockNumber,
      exteriorColor: faker.helpers.arrayElement(COLOURS),
      interiorColor: faker.helpers.arrayElement(INTERIORS),
      status: faker.helpers.weightedArrayElement<VehicleStatus>([
        { value: 'AVAILABLE', weight: 75 },
        { value: 'RESERVED', weight: 8 },
        { value: 'IN_TRANSIT', weight: 8 },
        { value: 'SOLD', weight: 6 },
        { value: 'UNAVAILABLE', weight: 3 },
      ]),
      source: 'MOCK' as const,
    };

    if (index < newCount + certifiedCount) {
      const catalog = faker.helpers.arrayElement(NISSAN_MODELS);
      const trim = faker.helpers.arrayElement(catalog.trims);
      const isNew = index < newCount;
      const year = isNew
        ? faker.helpers.arrayElement([2025, 2026])
        : faker.number.int({ min: 2022, max: 2024 });
      const msrp = isNew ? trim.msrp : roundTo(trim.msrp * (1 - (2026 - year) * 0.13), 100);
      return {
        ...common,
        vin: fakeVin(faker, NISSAN_WMI, year),
        year,
        make: 'Nissan',
        model: catalog.model,
        trim: trim.name,
        bodyStyle: catalog.bodyStyle,
        condition: isNew ? ('NEW' as const) : ('CERTIFIED' as const),
        mileage: isNew
          ? faker.number.int({ min: 5, max: 60 })
          : faker.number.int({ min: 15_000, max: 70_000 }),
        msrp,
        price: isNew ? msrp - roundTo(faker.number.int({ min: 0, max: 2_500 }), 250) : msrp,
        features: faker.helpers.arrayElements(catalog.features, {
          min: 2,
          max: catalog.features.length,
        }),
      };
    }

    const other = faker.helpers.arrayElement(USED_OTHER_MAKES);
    const year = faker.number.int({ min: 2016, max: 2023 });
    return {
      ...common,
      vin: fakeVin(faker, other.wmi, year),
      year,
      make: other.make,
      model: other.model,
      bodyStyle: other.bodyStyle,
      condition: 'USED' as const,
      mileage: faker.number.int({ min: 30_000, max: 180_000 }),
      price: roundTo(faker.number.int({ min: 9_000, max: 32_000 }), 100),
      features: faker.helpers.arrayElements(
        ['Bluetooth', 'Backup camera', 'Heated seats', 'AWD', 'Remote start'],
        {
          min: 1,
          max: 4,
        },
      ),
    };
  });
}

/** Pins the vehicles the AI scenario tests rely on (SPEC §36): available and sold 2026 Rogues. */
function pinScenarioVehicles(vehicles: DealershipSeed['vehicles']): void {
  const rogue = NISSAN_MODELS.find((model) => model.model === 'Rogue');
  if (!rogue || vehicles.length < 3) return;
  const pins = [
    { trim: 'SV', status: 'AVAILABLE' as const, price: 37_998 },
    { trim: 'SL', status: 'SOLD' as const, price: 43_498 },
    { trim: 'S', status: 'AVAILABLE' as const, price: 33_998 },
  ];
  pins.forEach((pin, index) => {
    const vehicle = vehicles[index];
    const trim = rogue.trims.find((candidate) => candidate.name === pin.trim);
    if (!vehicle || !trim) return;
    Object.assign(vehicle, {
      year: 2026,
      make: 'Nissan',
      model: 'Rogue',
      trim: trim.name,
      bodyStyle: rogue.bodyStyle,
      condition: 'NEW',
      status: pin.status,
      msrp: trim.msrp,
      price: pin.price,
      mileage: 12,
    });
  });
}

/**
 * Demo photos: drawings of the body style in the vehicle's colour, side, front and rear
 * (apps/web/public/media/vehicles, from apps/web/scripts/build-vehicle-art.ts). Paths are
 * on the web app, which serves the dashboard and the chat widget.
 */
export function vehicleImages(vehicle: {
  bodyStyle?: string | null;
  exteriorColor?: string | null;
}) {
  const body = vehicle.bodyStyle?.toLowerCase();
  const colour = vehicle.exteriorColor?.toLowerCase().replace(/\s+/g, '-');
  if (!body || !colour) return [];
  return ['side', 'front', 'rear'].map((view) => `/media/vehicles/${body}-${colour}-${view}.svg`);
}

function buildCustomers(config: DealershipSeedConfig, dealershipId: string) {
  return Array.from({ length: config.counts.customers }, (_, index) => {
    // Roughly a third of customers prefer Canadian French (SPEC §46).
    const french = index % 3 === 2;
    const faker = french ? fakerFR_CA : fakerEN_CA;
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    return {
      id: seedId(config.key, 'customer', index),
      dealershipId,
      firstName,
      lastName,
      email: `${asciiSlug(firstName)}.${asciiSlug(lastName)}.${config.key}${index + 1}@example.com`,
      phone: fictionalPhone(config.phoneOffset + index),
      preferredLocale: french ? 'fr-CA' : 'en',
      source: 'MOCK' as const,
    };
  });
}

function buildCustomerVehicles(
  faker: Faker,
  config: DealershipSeedConfig,
  customers: DealershipSeed['customers'],
) {
  return customers.map((customer, index) => {
    const catalog = faker.helpers.arrayElement(NISSAN_MODELS);
    const year = faker.number.int({ min: 2016, max: 2024 });
    return {
      id: seedId(config.key, 'customer-vehicle', index),
      dealershipId: customer.dealershipId,
      customerId: customer.id,
      vin: fakeVin(faker, NISSAN_WMI, year),
      year,
      make: 'Nissan',
      model: catalog.model,
      trim: faker.helpers.arrayElement(catalog.trims).name,
      mileage: (2026 - year) * faker.number.int({ min: 12_000, max: 22_000 }),
      source: 'MOCK' as const,
    };
  });
}

function buildServiceRecords(
  faker: Faker,
  config: DealershipSeedConfig,
  customerVehicles: DealershipSeed['customerVehicles'],
  now: Date,
  timeZone: string,
) {
  return Array.from({ length: config.counts.serviceRecords }, (_, index) => {
    const vehicle = customerVehicles[index % customerVehicles.length]!;
    const job = faker.helpers.arrayElement(SERVICE_JOBS);
    const daysAgo = faker.number.int({ min: 7, max: 720 });
    return {
      id: seedId(config.key, 'service-record', index),
      dealershipId: vehicle.dealershipId,
      customerVehicleId: vehicle.id,
      customerId: vehicle.customerId,
      serviceDate: localTime(now, businessDayOffset(now, -daysAgo, timeZone), 10, 0, timeZone),
      mileage: Math.max(1_000, (vehicle.mileage ?? 0) - daysAgo * 40),
      description: job.description,
      workPerformed: `${job.description}. Multi-point inspection completed.`,
      totalCost: job.cost,
      source: 'MOCK' as const,
    };
  });
}

function buildLeads(
  faker: Faker,
  config: DealershipSeedConfig,
  customers: DealershipSeed['customers'],
  vehicles: DealershipSeed['vehicles'],
  salesUserIds: string[],
) {
  const forSale = vehicles.filter((vehicle) => vehicle.status !== 'SOLD');
  return Array.from({ length: config.counts.leads }, (_, index) => {
    const customer = customers[index % customers.length]!;
    return {
      id: seedId(config.key, 'lead', index),
      dealershipId: customer.dealershipId,
      customerId: customer.id,
      vehicleId:
        faker.helpers.maybe(() => faker.helpers.arrayElement(forSale).id, { probability: 0.85 }) ??
        null,
      assignedUserId: salesUserIds.length ? salesUserIds[index % salesUserIds.length]! : null,
      status: faker.helpers.weightedArrayElement<LeadStatus>([
        { value: 'NEW', weight: 30 },
        { value: 'CONTACTED', weight: 25 },
        { value: 'QUALIFIED', weight: 15 },
        { value: 'APPOINTMENT_SET', weight: 15 },
        { value: 'WON', weight: 8 },
        { value: 'LOST', weight: 7 },
      ]),
      source: faker.helpers.arrayElement<LeadSource>([
        'WEB_CHAT',
        'WEBSITE_FORM',
        'PHONE',
        'WALK_IN',
        'REFERRAL',
      ]),
      notes: faker.helpers.arrayElement(NOTES),
      dataSource: 'MOCK' as const,
    };
  });
}

function buildAppointments(
  faker: Faker,
  config: DealershipSeedConfig,
  seed: Pick<DealershipSeed, 'customers' | 'customerVehicles' | 'vehicles' | 'leads'>,
  staff: { sales: string[]; service: string[] },
  now: Date,
  timeZone: string,
) {
  const available = seed.vehicles.filter((vehicle) => vehicle.status === 'AVAILABLE');
  return Array.from({ length: config.counts.appointments }, (_, index) => {
    const customer = seed.customers[index % seed.customers.length]!;
    const type = index % 2 === 0 ? 'SERVICE' : index % 3 === 0 ? 'SALES_VISIT' : 'TEST_DRIVE';
    const dayOffset = businessDayOffset(
      now,
      -14 + Math.floor((index * 35) / config.counts.appointments),
      timeZone,
    );
    const hour = 9 + (index % 7);
    const startsAt = localTime(now, dayOffset, hour, index % 2 === 0 ? 0 : 30, timeZone);
    const minutes = type === 'SERVICE' ? 90 : type === 'SALES_VISIT' ? 60 : 30;
    const past = startsAt < now;
    const status = past
      ? faker.helpers.weightedArrayElement<AppointmentStatus>([
          { value: 'COMPLETED', weight: 75 },
          { value: 'NO_SHOW', weight: 10 },
          { value: 'CANCELLED', weight: 15 },
        ])
      : faker.helpers.weightedArrayElement<AppointmentStatus>([
          { value: 'SCHEDULED', weight: 60 },
          { value: 'CONFIRMED', weight: 40 },
        ]);
    const pool = type === 'SERVICE' ? staff.service : staff.sales;
    const lead = seed.leads.find((candidate) => candidate.customerId === customer.id);
    return {
      id: seedId(config.key, 'appointment', index),
      dealershipId: customer.dealershipId,
      customerId: customer.id,
      type,
      status,
      startsAt,
      endsAt: addMinutes(startsAt, minutes),
      vehicleId:
        type === 'TEST_DRIVE' && available.length ? faker.helpers.arrayElement(available).id : null,
      customerVehicleId:
        type === 'SERVICE'
          ? (seed.customerVehicles.find((vehicle) => vehicle.customerId === customer.id)?.id ??
            null)
          : null,
      leadId: type !== 'SERVICE' ? (lead?.id ?? null) : null,
      assignedUserId: pool.length ? pool[index % pool.length]! : null,
    } satisfies Prisma.AppointmentUncheckedCreateInput & { id: string };
  });
}

/**
 * Builds a dealership's seed data. Pure and deterministic for a given config
 * and `now`: the same inputs always produce the same records and ids.
 */
export function buildDealershipSeed(config: DealershipSeedConfig, now: Date): DealershipSeed {
  const faker = fakerEN_CA;
  faker.seed(config.fakerSeed);
  fakerFR_CA.seed(config.fakerSeed + 1);

  const dealershipId = `seed-${config.key}`;
  const timeZone = config.dealership.timeZone ?? 'America/Moncton';

  const users = config.users.map((user, index) => ({
    id: seedId(config.key, 'user', index),
    dealershipId: user.role === 'SUPER_ADMIN' ? null : dealershipId,
    email: `${user.emailLocalPart}@${config.emailDomain}`,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    locale: user.locale,
  }));
  const idsWithRole = (...roles: UserRole[]) =>
    users.filter((user) => roles.includes(user.role)).map((user) => user.id);

  const built: DealershipSeed['vehicles'] = buildVehicles(faker, config, dealershipId);
  pinScenarioVehicles(built);
  const vehicles = built.map((vehicle) => ({ ...vehicle, images: vehicleImages(vehicle) }));
  const customers = buildCustomers(config, dealershipId);
  const customerVehicles = buildCustomerVehicles(faker, config, customers);
  const serviceRecords = buildServiceRecords(faker, config, customerVehicles, now, timeZone);
  const leads = buildLeads(
    faker,
    config,
    customers,
    vehicles,
    idsWithRole('SALES_AGENT', 'SALES_MANAGER'),
  );
  const appointments = buildAppointments(
    faker,
    config,
    { customers, customerVehicles, vehicles, leads },
    {
      sales: idsWithRole('SALES_AGENT', 'SALES_MANAGER'),
      service: idsWithRole('SERVICE_ADVISOR', 'SERVICE_MANAGER'),
    },
    now,
    timeZone,
  );

  return {
    dealership: { ...config.dealership, id: dealershipId },
    users,
    vehicles,
    customers,
    customerVehicles,
    serviceRecords,
    leads,
    appointments,
  };
}
