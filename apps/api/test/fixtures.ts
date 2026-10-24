import { createPrismaClient, type PrismaClient, type UserRole } from '@dealership/database';
import { hash } from '@node-rs/argon2';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

export const TEST_PASSWORD = 'correct horse battery staple';

export function testPrisma(): PrismaClient {
  return createPrismaClient(process.env.DATABASE_URL!);
}

/** Unique per test file, so files can run in parallel against one database. */
export function testRunId(): string {
  return randomUUID().slice(0, 8);
}

export async function createDealership(prisma: PrismaClient, id: string): Promise<string> {
  await prisma.dealership.create({ data: { id, name: `Test ${id}`, slug: id, isDemo: true } });
  return id;
}

export async function createUser(
  prisma: PrismaClient,
  input: {
    email: string;
    role: UserRole;
    dealershipId: string | null;
    isActive?: boolean;
    locale?: string;
  },
): Promise<string> {
  const user = await prisma.user.create({
    data: {
      ...input,
      // Stored lowercase, as login normalizes the email it receives.
      email: input.email.toLowerCase(),
      passwordHash: await hash(TEST_PASSWORD),
      firstName: 'Test',
      lastName: input.role,
    },
  });
  return user.id;
}

/** Removes everything a test created, children before parents. */
export async function cleanup(
  prisma: PrismaClient,
  dealershipIds: string[],
  emails: string[],
): Promise<void> {
  const users = await prisma.user.findMany({
    where: { OR: [{ email: { in: emails } }, { dealershipId: { in: dealershipIds } }] },
    select: { id: true },
  });
  const userIds = users.map((user) => user.id);
  const owned = { where: { dealershipId: { in: dealershipIds } } };
  await prisma.auditLog.deleteMany({
    where: { OR: [{ dealershipId: { in: dealershipIds } }, { actorUserId: { in: userIds } }] },
  });
  await prisma.learningSignal.deleteMany(owned);
  await prisma.conversationOutcome.deleteMany(owned);
  await prisma.messageFeedback.deleteMany(owned);
  await prisma.appointment.deleteMany(owned);
  await prisma.serviceRecord.deleteMany(owned);
  await prisma.serviceRequest.deleteMany(owned);
  await prisma.lead.deleteMany(owned);
  await prisma.customerVehicle.deleteMany(owned);
  await prisma.customer.deleteMany(owned);
  await prisma.vehicle.deleteMany(owned);
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.dealership.deleteMany({ where: { id: { in: dealershipIds } } });
}

export async function accessTokenFor(app: INestApplication, email: string): Promise<string> {
  const response = await request(app.getHttpServer())
    .post('/auth/login')
    .send({ email: email.toLowerCase(), password: TEST_PASSWORD })
    .expect(200);
  return response.body.accessToken as string;
}
