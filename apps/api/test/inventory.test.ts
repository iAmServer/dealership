import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiToolServices } from '../src/ai/tool-services.js';
import { createTestApp } from './app.js';
import {
  accessTokenFor,
  cleanup,
  createDealership,
  createUser,
  testPrisma,
  testRunId,
} from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-inv-a-${runId}`;
const B = `test-inv-b-${runId}`;
const DMS = `test-inv-dms-${runId}`;
const email = (who: string) => `${who}-${runId}@inventory-test.example.com`;
const id = (name: string) => `${name}-${runId}`;
/** Valid 17-character VINs, unique per run (the run id is hex, so never I, O or Q). */
const vin = (n: number) =>
  `1N4BL4BV${runId.slice(0, 5).toUpperCase()}${String(n).padStart(4, '0')}`;

let app: INestApplication;
const tokens = new Map<string, string>();
const call = (method: 'get' | 'post' | 'patch' | 'put', path: string, who = 'admin') =>
  request(app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

beforeAll(async () => {
  for (const dealership of [A, B, DMS]) await createDealership(prisma, dealership);
  await prisma.dealership.update({ where: { id: DMS }, data: { provider: 'KEYLOOP' } });
  await createUser(prisma, { email: email('admin'), role: 'DEALERSHIP_ADMIN', dealershipId: A });
  await createUser(prisma, { email: email('sales'), role: 'SALES_AGENT', dealershipId: A });
  await createUser(prisma, {
    email: email('dms-admin'),
    role: 'DEALERSHIP_ADMIN',
    dealershipId: DMS,
  });

  const nissan = { make: 'Nissan', condition: 'NEW' as const };
  await prisma.vehicle.createMany({
    data: [
      {
        ...nissan,
        id: id('rogue-sv'),
        dealershipId: A,
        vin: vin(1),
        year: 2026,
        model: 'Rogue',
        trim: 'SV',
        price: 37_998,
        status: 'AVAILABLE',
        features: ['AWD', 'Heated seats'],
      },
      {
        ...nissan,
        id: id('rogue-sl'),
        dealershipId: A,
        vin: vin(2),
        year: 2026,
        model: 'Rogue',
        trim: 'SL',
        price: 43_498,
        status: 'SOLD',
        features: ['AWD', 'Bose audio'],
      },
      {
        ...nissan,
        id: id('kicks'),
        dealershipId: A,
        vin: vin(3),
        year: 2025,
        model: 'Kicks',
        price: 25_998,
        status: 'IN_TRANSIT',
        features: [],
      },
      {
        ...nissan,
        id: id('b-rogue'),
        dealershipId: B,
        vin: vin(4),
        year: 2026,
        model: 'Rogue',
        price: 30_000,
        status: 'AVAILABLE',
        features: ['AWD'],
      },
    ],
  });

  app = await createTestApp();
  tokens.set('admin', await accessTokenFor(app, email('admin')));
  tokens.set('sales', await accessTokenFor(app, email('sales')));
  tokens.set('dms', await accessTokenFor(app, email('dms-admin')));
});

afterAll(async () => {
  await app?.close();
  await cleanup(prisma, [A, B, DMS], []);
  await prisma.$disconnect();
});

const ids = (vehicles: { id: string }[]) => vehicles.map((v) => v.id);

describe('GET /inventory/search (integration — needs PostgreSQL)', () => {
  it('combines filters, including comma-separated lists, within the dealership', async () => {
    expect(
      ids((await call('get', '/inventory/search?model=rogue', 'sales').expect(200)).body),
    ).toEqual([id('rogue-sv'), id('rogue-sl')]);
    expect(
      ids(
        (
          await call('get', '/inventory/search?model=Rogue&status=AVAILABLE&priceMax=45000').expect(
            200,
          )
        ).body,
      ),
    ).toEqual([id('rogue-sv')]);
    expect(
      ids((await call('get', '/inventory/search?status=AVAILABLE,IN_TRANSIT').expect(200)).body),
    ).toEqual([id('kicks'), id('rogue-sv')]);
    expect(
      ids((await call('get', '/inventory/search?features=AWD,Bose%20audio').expect(200)).body),
    ).toEqual([id('rogue-sl')]);
  });

  it('rejects invalid filters', async () => {
    expect((await call('get', '/inventory/search?status=GONE').expect(400)).body.code).toBe(
      'VALIDATION_FAILED',
    );
    expect((await call('get', '/inventory/search?priceMax=-1').expect(400)).body.code).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('reports a switched-off DMS integration instead of serving mock data', async () => {
    const response = await call('get', '/inventory/search', 'dms').expect(503);
    expect(response.body.code).toBe('PROVIDER_UNAVAILABLE');
  });
});

describe('GET /inventory/compare (integration — needs PostgreSQL)', () => {
  it('returns vehicles in order with differing attributes and a feature matrix', async () => {
    const { body } = await call(
      'get',
      `/inventory/compare?ids=${id('rogue-sv')},${id('rogue-sl')}`,
      'sales',
    ).expect(200);
    expect(ids(body.vehicles)).toEqual([id('rogue-sv'), id('rogue-sl')]);
    expect(body.attributes).toContainEqual({ field: 'trim', values: ['SV', 'SL'], differs: true });
    expect(body.attributes).toContainEqual({
      field: 'model',
      values: ['Rogue', 'Rogue'],
      differs: false,
    });
    expect(body.features).toContainEqual({ feature: 'Bose audio', present: [false, true] });
  });

  it('accepts only 2–4 different vehicles', async () => {
    await call('get', `/inventory/compare?ids=${id('rogue-sv')}`).expect(400);
    await call('get', `/inventory/compare?ids=${id('rogue-sv')},${id('rogue-sv')}`).expect(400);
    await call('get', '/inventory/compare?ids=a,b,c,d,e').expect(400);
  });

  it('cannot include another dealership’s vehicle', async () => {
    const response = await call(
      'get',
      `/inventory/compare?ids=${id('rogue-sv')},${id('b-rogue')}`,
    ).expect(404);
    expect(response.body.code).toBe('NOT_FOUND');
  });
});

describe('POST/PATCH /vehicles (integration — needs PostgreSQL)', () => {
  const newVehicle = () => ({
    vin: vin(10).toLowerCase(),
    year: 2026,
    make: 'Nissan',
    model: 'Pathfinder',
    condition: 'NEW',
    price: 45_998,
    stockNumber: id('NEW1'),
  });

  it('lets admins add a vehicle, normalizes the VIN, and audits it', async () => {
    const { body } = await call('post', '/vehicles').send(newVehicle()).expect(201);
    expect(body).toMatchObject({
      dealershipId: A,
      vin: vin(10),
      status: 'AVAILABLE',
      features: [],
      source: 'MOCK',
    });
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'vehicle.created', entityId: body.id },
    });
    expect(audit?.changes).toMatchObject({ model: 'Pathfinder', price: 45_998 });
  });

  it('rejects duplicates, bad VINs and users without inventory:manage', async () => {
    expect((await call('post', '/vehicles').send(newVehicle()).expect(409)).body.code).toBe(
      'CONFLICT',
    );
    await call('post', '/vehicles')
      .send({ ...newVehicle(), vin: 'OOOOOOOOOOOOOOOOO' })
      .expect(400);
    expect(
      (await call('post', '/vehicles', 'sales').send(newVehicle()).expect(403)).body.code,
    ).toBe('AUTH_FORBIDDEN');
  });

  it('updates fields, clears optional ones with null, and never changes the VIN', async () => {
    const { body } = await call('patch', `/vehicles/${id('kicks')}`)
      .send({ status: 'AVAILABLE', price: 24_998, trim: null })
      .expect(200);
    expect(body).toMatchObject({ status: 'AVAILABLE', price: 24_998, vin: vin(3) });
    expect(body.trim).toBeUndefined();
    await call('patch', `/vehicles/${id('kicks')}`)
      .send({ vin: vin(99) })
      .expect(400);
    await call('patch', `/vehicles/${id('kicks')}`)
      .send({})
      .expect(400);
  });

  it('cannot edit another dealership’s vehicle', async () => {
    await call('patch', `/vehicles/${id('b-rogue')}`)
      .send({ price: 1 })
      .expect(404);
  });

  it('refuses edits when inventory comes from the dealership’s DMS', async () => {
    const response = await call('post', '/vehicles', 'dms')
      .send({ ...newVehicle(), vin: vin(11) })
      .expect(409);
    expect(response.body.code).toBe('INVENTORY_MANAGED_EXTERNALLY');
  });
});

describe('/vehicles/:id/floor-price (integration — needs PostgreSQL)', () => {
  const path = `/vehicles/${id('rogue-sv')}/floor-price`;

  it('is set, read and cleared by inventory managers, and audited', async () => {
    expect((await call('put', path).send({ floorPrice: 36_500 }).expect(200)).body).toEqual({
      floorPrice: 36_500,
    });
    expect((await call('get', path).expect(200)).body).toEqual({ floorPrice: 36_500 });
    const audit = await prisma.auditLog.findFirst({
      where: { dealershipId: A, action: 'vehicle.floor_price_updated', entityId: id('rogue-sv') },
    });
    expect(audit).not.toBeNull();
    await call('put', path).send({ floorPrice: null }).expect(200);
    expect((await call('get', path).expect(200)).body).toEqual({ floorPrice: null });
  });

  it('reaches the tools by VIN, and never appears in vehicle or inventory responses', async () => {
    await call('put', path).send({ floorPrice: 36_500 }).expect(200);
    const tools = app.get(ApiToolServices);
    expect(await tools.inventory.floorPrice({ dealershipId: A, locale: 'en' }, vin(1))).toBe(
      36_500,
    );
    // Another dealership's tools never see it.
    expect(await tools.inventory.floorPrice({ dealershipId: B, locale: 'en' }, vin(1))).toBeNull();
    for (const response of [
      await call('get', `/vehicles/${id('rogue-sv')}`).expect(200),
      await call('get', '/vehicles').expect(200),
      await call('get', '/inventory/search?model=Rogue').expect(200),
    ])
      expect(JSON.stringify(response.body)).not.toContain('floorPrice');
  });

  it('is for inventory managers of the dealership only', async () => {
    await call('get', path, 'sales').expect(403);
    await call('put', path, 'sales').send({ floorPrice: 1 }).expect(403);
    await call('put', `/vehicles/${id('b-rogue')}/floor-price`)
      .send({ floorPrice: 1 })
      .expect(404);
    await call('put', path).send({ floorPrice: -5 }).expect(400);
    await call('put', path).send({ floorPrice: 1, price: 2 }).expect(400);
  });

  it('can be set when the DMS manages the inventory', async () => {
    const dmsVehicle = await prisma.vehicle.create({
      data: {
        id: id('dms-rogue'),
        dealershipId: DMS,
        vin: vin(50),
        year: 2026,
        make: 'Nissan',
        model: 'Rogue',
        condition: 'NEW',
        price: 37_998,
        source: 'KEYLOOP',
      },
    });
    await call('put', `/vehicles/${dmsVehicle.id}/floor-price`, 'dms')
      .send({ floorPrice: 36_000 })
      .expect(200);
  });
});
