import { XMLParser, XMLValidator } from 'fast-xml-parser';

/** What the assistant knows about a lead, for its ADF/XML copy (Stage 11.6). */
export interface AdfLead {
  leadId: string;
  /** `new` the first time, `resend` for an update of the same lead. */
  status: 'new' | 'resend';
  requestedAt: Date;
  customer: {
    firstName: string;
    lastName: string;
    email?: string;
    phone?: string;
    /** `en` or `fr-CA`; told to the CRM so staff answer in the right language. */
    locale: string;
  };
  vehicle?: {
    year: number;
    make: string;
    model: string;
    trim?: string;
    vin?: string;
    stockNumber?: string;
    condition: 'NEW' | 'USED' | 'CERTIFIED';
    price?: number;
  };
  /** The customer's words or the assistant's notes; any language. */
  comments?: string;
  dealershipName: string;
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** Escapes text and attribute values; drops characters XML 1.0 forbids. */
export function escapeXml(value: string): string {
  return (
    value
      // XML 1.0 forbids these control characters even when escaped.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/[&<>"']/g, (char) => ENTITIES[char]!)
  );
}

const element = (name: string, value: string | number | undefined, attributes = '') =>
  value === undefined || value === ''
    ? ''
    : `<${name}${attributes}>${escapeXml(String(value))}</${name}>`;

const LANGUAGE = (locale: string) => (locale === 'fr-CA' ? 'French' : 'English');

/**
 * The lead as ADF 1.0 (Auto-lead Data Format), which almost every dealer CRM
 * accepts by email. Every value is escaped; the document is UTF-8.
 */
export function buildAdfLead(lead: AdfLead): string {
  const { customer, vehicle } = lead;
  const vehicleXml = vehicle
    ? `<vehicle interest="buy" status="${vehicle.condition === 'NEW' ? 'new' : 'used'}">` +
      element('year', vehicle.year) +
      element('make', vehicle.make) +
      element('model', vehicle.model) +
      element('vin', vehicle.vin) +
      element('stock', vehicle.stockNumber) +
      element('trim', vehicle.trim) +
      element('price', vehicle.price, ' type="asking" currency="CAD"') +
      '</vehicle>'
    : // ADF needs a vehicle; none was chosen yet.
      '<vehicle interest="buy" status="new"><year></year><make></make><model></model></vehicle>';
  const comments = [lead.comments, `Preferred language: ${LANGUAGE(customer.locale)}`]
    .filter(Boolean)
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?adf version="1.0"?>',
    '<adf>',
    `<prospect status="${lead.status}">`,
    element('id', lead.leadId, ' sequence="1" source="AI assistant"'),
    element('requestdate', lead.requestedAt.toISOString()),
    vehicleXml,
    '<customer><contact>',
    element('name', customer.firstName, ' part="first"'),
    element('name', customer.lastName, ' part="last"'),
    element('email', customer.email),
    element('phone', customer.phone, ' type="voice"'),
    '</contact>',
    element('comments', comments),
    '</customer>',
    `<vendor>${element('vendorname', lead.dealershipName)}</vendor>`,
    `<provider>${element('name', `${lead.dealershipName} AI assistant`, ' part="full"')}</provider>`,
    '</prospect>',
    '</adf>',
  ].join('\n');
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@' });

/**
 * Checks a document against what ADF 1.0 requires of a prospect: well-formed XML,
 * a request date, a vehicle with year/make/model, and a customer contact with a
 * name and an email or phone. Returns the problems (empty when valid).
 */
export function validateAdf(xml: string): string[] {
  const wellFormed = XMLValidator.validate(xml);
  if (wellFormed !== true) return [`Not well-formed: ${wellFormed.err.msg}`];
  const prospect = parser.parse(xml)?.adf?.prospect as Record<string, unknown> | undefined;
  if (!prospect) return ['Missing adf/prospect'];
  const problems: string[] = [];
  if (!prospect.requestdate) problems.push('Missing prospect/requestdate');
  const vehicle = prospect.vehicle as Record<string, unknown> | undefined;
  if (!vehicle) problems.push('Missing prospect/vehicle');
  else
    for (const field of ['year', 'make', 'model'])
      if (!(field in vehicle)) problems.push(`Missing vehicle/${field}`);
  const contact = (prospect.customer as { contact?: Record<string, unknown> } | undefined)?.contact;
  if (!contact) problems.push('Missing customer/contact');
  else {
    if (!contact.name) problems.push('Missing contact/name');
    if (!contact.email && !contact.phone) problems.push('Missing contact/email or contact/phone');
  }
  if (!(prospect.vendor as Record<string, unknown> | undefined)?.vendorname)
    problems.push('Missing vendor/vendorname');
  return problems;
}
