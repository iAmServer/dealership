import { hash } from '@node-rs/argon2';
import { config } from 'dotenv';
import { pathToFileURL } from 'node:url';
import { createPrismaClient, type PrismaClient } from '../src/index.js';
import { buildDealershipSeed, type DealershipSeed } from './build.js';
import { RALLYE_DEMO_NISSAN, RIVERVIEW_DEMO_MOTORS, SUPER_ADMIN } from './dealerships.js';
import { buildKnowledge } from './knowledge.js';

/** Development-only password shared by every seeded user. Documented in the README. */
export const SEED_PASSWORD = 'DemoPassword!2026';

type Db = Pick<
  PrismaClient,
  | 'dealership'
  | 'user'
  | 'vehicle'
  | 'customer'
  | 'customerVehicle'
  | 'serviceRecord'
  | 'lead'
  | 'appointment'
  | 'knowledgeSource'
  | 'document'
  | 'departmentHours'
  | 'appointmentTypeSettings'
  | 'chatWidget'
>;

const minutes = (hours: number, mins = 0) => hours * 60 + mins;

/** Public widget key for the demo dealership's web chat (fixed, so local pages can embed it). */
export const DEMO_WIDGET_KEY = 'wk_demo_rallye_nissan';

async function seedChatWidget(db: Db, dealershipId: string): Promise<void> {
  await db.chatWidget.upsert({
    where: { dealershipId },
    create: { dealershipId, key: DEMO_WIDGET_KEY },
    update: {},
  });
}

/** Fictional opening hours for the demo dealership (Stage 2.3 scheduling settings). */
async function seedScheduling(db: Db, dealershipId: string): Promise<void> {
  const weekdays = [1, 2, 3, 4, 5];
  await db.departmentHours.createMany({
    skipDuplicates: true,
    data: [
      ...weekdays.map((weekday) => ({
        dealershipId,
        department: 'SALES' as const,
        weekday,
        opensAtMinute: minutes(9),
        closesAtMinute: minutes(20),
      })),
      {
        dealershipId,
        department: 'SALES',
        weekday: 6,
        opensAtMinute: minutes(9),
        closesAtMinute: minutes(17),
      },
      ...weekdays.map((weekday) => ({
        dealershipId,
        department: 'SERVICE' as const,
        weekday,
        opensAtMinute: minutes(7, 30),
        closesAtMinute: minutes(17, 30),
      })),
      {
        dealershipId,
        department: 'SERVICE',
        weekday: 6,
        opensAtMinute: minutes(8),
        closesAtMinute: minutes(12),
      },
    ],
  });
  await db.appointmentTypeSettings.createMany({
    skipDuplicates: true,
    data: [
      { dealershipId, type: 'SALES_VISIT', durationMinutes: 60, capacity: 3, stepMinutes: 30 },
      { dealershipId, type: 'TEST_DRIVE', durationMinutes: 30, capacity: 2, stepMinutes: 30 },
      { dealershipId, type: 'SERVICE', durationMinutes: 90, capacity: 3, stepMinutes: 30 },
    ],
  });
}

/**
 * Create-only upserts keyed on fixed ids: a second run inserts nothing and
 * never overwrites changes made while using the app.
 */
async function insertMissing<T extends { id: string }>(
  rows: T[],
  upsert: (args: { where: { id: string }; create: T; update: object }) => Promise<unknown>,
): Promise<void> {
  for (const row of rows) {
    await upsert({ where: { id: row.id }, create: row, update: {} });
  }
}

async function seedDealership(db: Db, seed: DealershipSeed, passwordHash: string): Promise<void> {
  await insertMissing([seed.dealership], (args) => db.dealership.upsert(args));
  await insertMissing(
    seed.users.map((user) => ({ ...user, passwordHash })),
    (args) => db.user.upsert(args),
  );
  await insertMissing(seed.vehicles, (args) => db.vehicle.upsert(args));
  // Vehicles seeded before they had photos get them; photos set since are kept.
  for (const { id, images } of seed.vehicles)
    await db.vehicle.updateMany({ where: { id, images: { isEmpty: true } }, data: { images } });
  await insertMissing(seed.customers, (args) => db.customer.upsert(args));
  await insertMissing(seed.customerVehicles, (args) => db.customerVehicle.upsert(args));
  await insertMissing(seed.serviceRecords, (args) => db.serviceRecord.upsert(args));
  await insertMissing(seed.leads, (args) => db.lead.upsert(args));
  await insertMissing(seed.appointments, (args) => db.appointment.upsert(args));
}

export async function seedDatabase(db: Db, now = new Date()): Promise<void> {
  const passwordHash = await hash(SEED_PASSWORD);

  const rallye = buildDealershipSeed(RALLYE_DEMO_NISSAN, now);
  await seedDealership(db, rallye, passwordHash);
  await seedScheduling(db, rallye.dealership.id);
  await seedChatWidget(db, rallye.dealership.id);
  const knowledge = buildKnowledge(rallye.dealership.id, RALLYE_DEMO_NISSAN.dealership.website!);
  await insertMissing(knowledge.sources, (args) => db.knowledgeSource.upsert(args));
  // Originals before translations, so translationOfId always points at an existing row.
  const ordered = [...knowledge.documents].sort(
    (a, b) => Number(!!a.translationOfId) - Number(!!b.translationOfId),
  );
  await insertMissing(ordered, (args) => db.document.upsert(args));

  await seedDealership(db, buildDealershipSeed(RIVERVIEW_DEMO_MOTORS, now), passwordHash);
  await insertMissing([{ ...SUPER_ADMIN, passwordHash }], (args) => db.user.upsert(args));
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed demo data with NODE_ENV=production');
  }
  config({ path: '../../.env', quiet: true });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const prisma = createPrismaClient(url);
  try {
    await seedDatabase(prisma);
    console.log('Seeded fictional demo data: Rallye Demo Nissan and Riverview Demo Motors.');
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
