import { XMLParser } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import { buildAdfLead, escapeXml, validateAdf, type AdfLead } from './adf.js';

const base: AdfLead = {
  leadId: 'lead-1',
  status: 'new',
  requestedAt: new Date('2026-10-04T15:00:00Z'),
  customer: { firstName: 'Léa', lastName: 'Gauvin', email: 'lea@example.com', locale: 'fr-CA' },
  vehicle: {
    year: 2026,
    make: 'Nissan',
    model: 'Rogue',
    trim: 'SV',
    vin: '5N1BT3BB8RC000001',
    stockNumber: 'R26-001',
    condition: 'NEW',
    price: 37998,
  },
  comments: 'J’aimerais un essai routier samedi & connaître le prix <taxes incluses>.',
  dealershipName: 'Rallye Demo Nissan',
};
const parse = (xml: string) =>
  new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' }).parse(xml);

describe('ADF/XML lead delivery', () => {
  it('builds a valid lead in French, escaping every value and keeping accents', () => {
    const xml = buildAdfLead(base);
    expect(validateAdf(xml)).toEqual([]);
    expect(xml).toContain('<?adf version="1.0"?>');
    expect(xml).toContain('&amp; connaître le prix &lt;taxes incluses&gt;.');
    const prospect = parse(xml).adf.prospect;
    expect(prospect['@status']).toBe('new');
    expect(prospect.customer.contact.name).toEqual([
      { '#text': 'Léa', '@part': 'first' },
      { '#text': 'Gauvin', '@part': 'last' },
    ]);
    expect(prospect.customer.comments).toContain('Preferred language: French');
    expect(prospect.vehicle).toMatchObject({
      year: 2026,
      make: 'Nissan',
      model: 'Rogue',
      stock: 'R26-001',
    });
  });

  it('builds a valid English update without a vehicle yet', () => {
    const xml = buildAdfLead({
      ...base,
      status: 'resend',
      customer: { firstName: 'Sam', lastName: "O'Brien", phone: '+15065550100', locale: 'en' },
      vehicle: undefined,
      comments: 'Wants a quote "this week".',
    });
    expect(validateAdf(xml)).toEqual([]);
    expect(xml).toContain('O&apos;Brien');
    expect(xml).toContain('&quot;this week&quot;');
    expect(parse(xml).adf.prospect.customer.comments).toContain('Preferred language: English');
  });

  it('can’t be broken by injected markup, and flags invalid documents', () => {
    const xml = buildAdfLead({
      ...base,
      customer: { ...base.customer, lastName: '</name></contact><evil/>' },
    });
    expect(validateAdf(xml)).toEqual([]);
    expect(escapeXml('a\u0000b')).toBe('ab');
    expect(validateAdf('<adf><prospect>')[0]).toMatch(/Not well-formed/);
    expect(
      validateAdf(
        '<?xml version="1.0"?><adf><prospect><customer><contact/></customer></prospect></adf>',
      ),
    ).toEqual(
      expect.arrayContaining([
        'Missing prospect/requestdate',
        'Missing prospect/vehicle',
        'Missing vendor/vendorname',
      ]),
    );
  });
});
