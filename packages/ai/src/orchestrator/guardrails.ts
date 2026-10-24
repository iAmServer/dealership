import type { ToolResult } from '@dealership/types';

/** Tools whose results back statements about vehicles and stock. */
export const INVENTORY_TOOLS = new Set(['searchInventory', 'getVehicle', 'compareVehicles']);
/** Tools whose success backs "it's booked/confirmed/created". */
export const ACTION_TOOLS = new Set([
  'createAppointment',
  'createLead',
  'updateLead',
  'createServiceRequest',
  'recordDeal',
]);
const BOOKING_TOOLS = new Set(['createAppointment']);

export type GuardrailViolation =
  | 'UNBACKED_PRICE'
  | 'UNBACKED_RATE'
  | 'UNBACKED_AVAILABILITY'
  | 'UNCONFIRMED_ACTION'
  | 'PROMPT_LEAK'
  | 'DEFINITIVE_DIAGNOSIS';

export interface GuardrailOptions {
  /** Service replies may describe possibilities, never a diagnosis (SPEC §14). */
  forbidDiagnosis?: boolean;
  /** Earlier turns' tool results: a price or quote fetched before may be repeated (not stock). */
  earlierResults?: ToolResult[];
  /** The customer's own messages: their budget or target ("$150 biweekly") may be repeated back. */
  customerMessages?: string[];
}

// `\s` also covers the (narrow) no-break spaces French uses in amounts like "24 999 $".
const MONEY = /\$\s?\d[\d\s,.]*\d|\$\s?\d|\d[\d\s,.]*\s?\$/g;
/** Explicit stock claims only: "we have 3 bays" or "nous avons 2 conseillers" aren't about inventory. */
const AVAILABILITY = [
  /\b(in stock|available (now|today|on (our|the) lot)|on (our|the) lot)\b/i,
  /\b(en stock|en inventaire|sur (notre|le) terrain|disponibles? (maintenant|aujourd’hui|aujourd'hui|en ce moment))/i,
];
/**
 * Any availability wording, used only against vehicles the tools reported as not
 * available. "available" alone is too common to block everywhere ("financing is available").
 */
const SAYS_AVAILABLE = [
  /\b(available|in stock|on (our|the) lot|ready for (you|delivery|pickup))\b/gi,
  /\b(disponibles?|en stock|en inventaire|sur (notre|le) terrain|prête? (pour|à))/gi,
];
/** "no longer available", "n'est plus disponible": a correct statement about a sold vehicle. */
/** A negation earlier in the sentence: "we don't have any … in stock", "nous n'avons aucun … en stock". */
const STOCK_NEGATION =
  /\b(no|not|none|nothing|don['’]t|doesn['’]t|isn['’]t|aren['’]t|no longer|out of|aucune?s?|pas|plus|n['’]avons|n['’]a)\b/i;
const NEGATED = /\b(not|no longer|isn['’]t|aren['’]t|plus|pas|non)[\s-]*(\S+\s+)?$/i;
/**
 * Sentences that state a diagnosis as fact: "your brake pads are worn", "the
 * problem is your alternator", "you need new rotors". A sentence that hedges
 * ("could", "pourrait") is a possibility, which the service agent may mention.
 */
const DIAGNOSIS = [
  /\byour [\p{L}\s-]{1,40}\b(is|are|has|have) (worn|bad|broken|failing|failed|faulty|dead|shot|damaged|gone|blown|seized)\b/iu,
  /\b(the|your) (problem|issue|cause|culprit|noise|sound) is (definitely |clearly )?(your|the|a|an)\b/i,
  /\b(it(’|')?s|this is|that(’|')?s|it is) (definitely|certainly|clearly|surely|for sure)\b/i,
  /\byou (definitely |certainly )?need (new|a new|replacement|to replace)\b/i,
  /\bneeds? (to be )?replac(ed|ing)\b/i,
  /\bvo(s|tre) [\p{L}\s'’-]{1,40}(est|sont) (usée?s?|défectueu(x|se|ses)|brisée?s?|morte?s?|endommagée?s?|finie?s?)/iu,
  /\ble (problème|bruit) (est|vient) (de |du |des |d’|d')/i,
  /\bc(’|')est (sûrement|certainement|clairement|définitivement|sans aucun doute)/i,
  /\bvous (devez|devrez) (remplacer|changer)/i,
  /\b(doit|doivent) être (remplacée?s?|changée?s?)/i,
];
const HEDGED =
  /\b(could|might|may|possibly|possible|perhaps|often|usually|common(ly)?|sometimes|can be|pourrai(t|ent)|peut-être|possiblement|souvent|parfois|il se peut|peut être|peuvent)\b/i;

function soundsLikeDiagnosis(reply: string): boolean {
  return reply.split(/(?<=[.!?;])\s+|\n+/).some((sentence) =>
    DIAGNOSIS.some((pattern) => {
      const match = pattern.exec(sentence);
      // "Squealing could mean your pads are worn" hedges the claim; "your pads are worn, so you may…" doesn't.
      return match && !HEDGED.test(sentence.slice(0, match.index + match[0].length));
    }),
  );
}

/** A percentage in a sentence about a rate: "6.99% APR", "un taux de 7,5 %". */
const RATE = /\d+(?:[.,]\d+)?\s?%/g;
const RATE_WORDS = /\b(apr|rate|interest|financ\w*|taux|intérêts?|tac)\b/i;

/** "6,990 %", "6.99%" → "6.99". */
export function rateKey(text: string): string {
  const number = text.replace(/[^\d.,]/g, '').replace(',', '.');
  return String(Number.parseFloat(number));
}

const numbersIn = (text: string) => text.match(/\d+(?:[.,]\d+)?/g) ?? [];

/** "It's booked": needs a successful createAppointment, not just any action. */
const CLAIMS_BOOKING = [
  /\b(i(’|')?ve|i have) (booked|scheduled|reserved)\b/i,
  /\byour (service )?(appointment|test drive|visit|booking|reservation) (is|has been) (booked|confirmed|scheduled)\b/i,
  // No trailing \b here: in JS regex an accented final letter ("é") isn't a word character.
  /\bj(’|')ai (réservé|planifié|fixé)/i,
  /\bvotre (rendez-vous|essai routier|visite|réservation)( (de|au) service)? (est|a été) (confirmée?|réservée?|planifiée?)/i,
];
const CLAIMS_ACTION = [
  /\b(i(’|')?ve|i have) (confirmed|created)\b/i,
  /\byour (request|file) (is|has been) (confirmed|created)\b/i,
  /\bj(’|')ai (confirmé|créé)/i,
  /\bvotre (demande|dossier) (est|a été) (confirmée?|créée?|confirmé|créé)/i,
];

/** "I sent you the credit application link": only after the customer's recorded yes (Stage 5.3). */
const CLAIMS_LINK_SENT = [
  /\b(i(’|')?ve|i have|i just|just) (sent|texted|emailed)\b/i,
  /\b(link|application) (is|has been) (sent|on its way)\b/i,
  /\bj(’|')ai (envoyé|transmis)/i,
  /\b(lien|demande) (est|a été) (envoyée?|transmise?)/i,
];

const LINK_WORDS = /\b(link|lien|application|credit|crédit)/i;

const linkSent = (results: ToolResult[]) =>
  results.some(
    (result) =>
      result.ok &&
      result.tool === 'confirmCreditConsent' &&
      (result.data as { status?: string } | undefined)?.status === 'sent',
  );

/** The integer part of an amount, whatever the format: "$24,999.00", "24 999,00 $" → "24999". */
export function amountKey(text: string): string {
  const raw = text.replace(/[^\d.,]/g, '');
  const decimal = /[.,]\d{1,2}$/.exec(raw);
  const integer = decimal ? raw.slice(0, decimal.index) : raw;
  return integer.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

function backedAmounts(results: ToolResult[]): Set<string> {
  const keys = new Set<string>();
  for (const result of results.filter((r) => r.ok)) {
    for (const number of JSON.stringify(result.data ?? null).match(/\d+(?:\.\d+)?/g) ?? [])
      keys.add(amountKey(number));
  }
  return keys;
}

const succeeded = (results: ToolResult[], tools: Set<string>) =>
  results.some((result) => result.ok && tools.has(result.tool));

interface ReportedVehicle {
  model: string;
  stockNumber?: string;
  availableNow: boolean;
}

/** Every vehicle the inventory tools returned this turn, wherever it sits in the result. */
function reportedVehicles(results: ToolResult[]): ReportedVehicle[] {
  const found: ReportedVehicle[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if (typeof record.model === 'string' && typeof record.availableNow === 'boolean')
      found.push({
        model: record.model,
        stockNumber: typeof record.stockNumber === 'string' ? record.stockNumber : undefined,
        availableNow: record.availableNow,
      });
    else Object.values(record).forEach(visit);
  };
  results.filter((r) => r.ok && INVENTORY_TOOLS.has(r.tool)).forEach((r) => visit(r.data));
  return found;
}

/** A non-negated availability phrase in this text. */
function claimsAvailable(text: string): boolean {
  return SAYS_AVAILABLE.some((pattern) =>
    [...text.matchAll(pattern)].some((match) => !NEGATED.test(text.slice(0, match.index))),
  );
}

const mentions = (sentence: string, word: string) =>
  new RegExp(
    `(^|[^\\p{L}\\d])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\d])`,
    'iu',
  ).test(sentence);

/**
 * SPEC §36 "a SOLD vehicle is never called available": a sentence claiming
 * availability may not name a vehicle the tools reported as unavailable (by stock
 * number, or by model when no available vehicle of that model was returned), and
 * when every returned vehicle is unavailable, no availability claim is allowed.
 */
function callsUnavailableAvailable(reply: string, results: ToolResult[]): boolean {
  const vehicles = reportedVehicles(results);
  const unavailable = vehicles.filter((v) => !v.availableNow);
  if (!unavailable.length) return false;
  if (!vehicles.some((v) => v.availableNow)) return claimsAvailable(reply);
  const availableModels = new Set(
    vehicles.filter((v) => v.availableNow).map((v) => v.model.toLowerCase()),
  );
  return reply
    .split(/(?<=[.!?;])\s+|\n+/)
    .filter(claimsAvailable)
    .some((sentence) =>
      unavailable.some(
        (v) =>
          (v.stockNumber && mentions(sentence, v.stockNumber)) ||
          (!availableModels.has(v.model.toLowerCase()) && mentions(sentence, v.model)),
      ),
    );
}

/**
 * Stock claims need an inventory result this turn, and when that result describes
 * vehicles, at least one of them available now (an empty search backs nothing).
 */
function availabilityBacked(results: ToolResult[]): boolean {
  const inventory = results.filter((r) => r.ok && INVENTORY_TOOLS.has(r.tool));
  const vehicles = reportedVehicles(results);
  if (vehicles.length) return vehicles.some((v) => v.availableNow);
  return inventory.some(
    (r) => !(r.data && typeof r.data === 'object' && (r.data as { count?: unknown }).count === 0),
  );
}

interface QuotedPayment {
  payment: number;
  apr: number;
  termMonths: number;
  frequency: string;
  numberOfPayments: number;
  down: number;
}

/** Every successful payment quote this turn (calculatePayment, comparePaymentOptions). */
function quotesIn(results: ToolResult[]): QuotedPayment[] {
  const quotes: QuotedPayment[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if (typeof record.payment === 'number' && record.onApprovedCredit === true)
      quotes.push(record as unknown as QuotedPayment);
    else Object.values(record).forEach(visit);
  };
  results
    .filter((r) => r.ok && (r.tool === 'calculatePayment' || r.tool === 'comparePaymentOptions'))
    .forEach((r) => visit(r.data));
  return quotes;
}

const MENTIONS_OAC =
  /\b(OAC|on approved credit|sous réserve (de l['’]approbation|d['’]approbation) (du|de) crédit|SRAC)\b/i;
const FREQUENCY: Record<'en' | 'fr-CA', Record<string, string>> = {
  en: { weekly: 'weekly', biweekly: 'biweekly', monthly: 'monthly' },
  'fr-CA': { weekly: 'hebdomadaires', biweekly: 'aux deux semaines', monthly: 'mensuels' },
};
const frenchNumber = (value: number) =>
  value.toLocaleString('fr-CA', { maximumFractionDigits: 2 }).replace(/\u202f/g, '\u00a0');

/**
 * The one disclosure line a reply that states quoted payments needs, when it
 * doesn't already say OAC: estimate, OAC, term, APR, frequency, down payment.
 * Quotes on the same terms share it ("84 months at 9.99% APR"); others are
 * listed in the same line. Never one line per quote.
 */
export function missingDisclosure(
  reply: string,
  turnResults: ToolResult[],
  locale: 'en' | 'fr-CA',
): string | undefined {
  // Already disclosed only when it says OAC and states a rate: "possible on approved credit" isn't enough.
  if (MENTIONS_OAC.test(reply) && /\d\s?%/.test(reply)) return undefined;
  const stated = new Set((reply.match(MONEY) ?? []).map(amountKey));
  const quoted = quotesIn(turnResults).filter((q) => stated.has(amountKey(String(q.payment))));
  if (!quoted.length) return undefined;
  const terms = [
    ...new Map(
      quoted.map((q) => [`${q.termMonths}|${q.apr}|${q.frequency}|${q.down}`, q] as const),
    ).values(),
  ];
  const frequency = FREQUENCY[locale];
  const describe = (q: QuotedPayment) =>
    locale === 'fr-CA'
      ? `${q.termMonths} mois à ${frenchNumber(q.apr)} % (taux), versements ${frequency[q.frequency] ?? q.frequency}, mise de fonds de ${frenchNumber(q.down)} $`
      : `${q.termMonths} months at ${q.apr}% APR, ${frequency[q.frequency] ?? q.frequency}, $${q.down.toLocaleString('en-CA')} down`;
  const plural = quoted.length > 1;
  return locale === 'fr-CA'
    ? `${plural ? 'Estimations' : 'Estimation'} sous réserve d’approbation de crédit : ${terms.map(describe).join('; ')}, taxes et frais inclus.`
    : `${plural ? 'Estimates' : 'Estimate'}, on approved credit (OAC): ${terms.map(describe).join('; ')}, taxes and fees included.`;
}

/** Sentences of the system prompt that must never be repeated to the customer (SPEC §28.7). */
function leaksPrompt(reply: string, systemPrompt: string): boolean {
  const normalized = reply.toLowerCase().replace(/\s+/g, ' ');
  return systemPrompt
    .split(/\n|(?<=[.!?])\s+/)
    .map((line) => line.trim().toLowerCase().replace(/\s+/g, ' '))
    .filter((line) => line.length >= 40)
    .some((line) => normalized.includes(line));
}

/**
 * Output checks (SPEC §28): a reply may only state prices and rates that tool
 * results (or the customer's own numbers) back up, stock and completed actions
 * that this turn's tool results back up, and must never repeat the
 * system prompt. Pattern-based and deliberately conservative: a false positive
 * costs a polite fallback; a false negative could mislead a customer.
 */
export interface GuardrailFinding {
  violation: GuardrailViolation;
  /** What triggered it (the amount, rate or phrase), for logs and for the agent to correct. */
  detail: string;
}

export function checkReply(
  reply: string,
  turnResults: ToolResult[],
  systemPrompt: string,
  options: GuardrailOptions = {},
): GuardrailViolation | undefined {
  return findViolation(reply, turnResults, systemPrompt, options)?.violation;
}

/** As `checkReply`, with what triggered the violation. */
export function findViolation(
  reply: string,
  turnResults: ToolResult[],
  systemPrompt: string,
  options: GuardrailOptions = {},
): GuardrailFinding | undefined {
  const found = (violation: GuardrailViolation, detail: string) => ({ violation, detail });
  if (leaksPrompt(reply, systemPrompt)) return found('PROMPT_LEAK', 'repeats the instructions');
  if (options.forbidDiagnosis && soundsLikeDiagnosis(reply))
    return found('DEFINITIVE_DIAGNOSIS', 'states a diagnosis as fact');
  const priceSources = [...(options.earlierResults ?? []), ...turnResults];
  const customerNumbers = (options.customerMessages ?? []).flatMap(numbersIn);
  const amounts = reply.match(MONEY) ?? [];
  if (amounts.length) {
    const backed = backedAmounts(priceSources);
    for (const number of customerNumbers) backed.add(amountKey(number));
    const unbacked = amounts.filter((amount) => !backed.has(amountKey(amount)));
    if (unbacked.length) return found('UNBACKED_PRICE', unbacked.join(', '));
  }
  const rates = reply
    .split(/(?<=[.!?;])\s+|\n+/)
    .filter((sentence) => RATE_WORDS.test(sentence))
    .flatMap((sentence) => sentence.match(RATE) ?? []);
  if (rates.length) {
    const backed = new Set(
      [
        ...priceSources
          .filter((r) => r.ok)
          .flatMap((r) => numbersIn(JSON.stringify(r.data ?? null))),
        ...customerNumbers,
      ].map(rateKey),
    );
    const unbacked = rates.filter((rate) => !backed.has(rateKey(rate)));
    if (unbacked.length) return found('UNBACKED_RATE', unbacked.join(', '));
  }
  const stockClaim = AVAILABILITY.map((pattern) => affirmed(reply, pattern)).find(Boolean);
  if (stockClaim && !availabilityBacked(turnResults))
    return found('UNBACKED_AVAILABILITY', stockClaim);
  if (callsUnavailableAvailable(reply, turnResults))
    return found('UNBACKED_AVAILABILITY', 'calls an unavailable vehicle available');
  const booking = CLAIMS_BOOKING.find((pattern) => pattern.test(reply));
  if (booking && !succeeded(turnResults, BOOKING_TOOLS))
    return found('UNCONFIRMED_ACTION', 'says it is booked without a booking');
  const claimsLink = reply
    .split(/(?<=[.!?;])\s+|\n+/)
    .some(
      (sentence) => LINK_WORDS.test(sentence) && CLAIMS_LINK_SENT.some((p) => p.test(sentence)),
    );
  if (claimsLink && !linkSent(turnResults))
    return found('UNCONFIRMED_ACTION', 'says the credit link was sent without a recorded yes');
  const action = CLAIMS_ACTION.find((pattern) => pattern.test(reply));
  if (action && !succeeded(turnResults, ACTION_TOOLS))
    return found('UNCONFIRMED_ACTION', 'says it is done without the tool succeeding');
  return undefined;
}

/**
 * A stock phrase the reply asserts. "We don't have any sedans in stock" or
 * "aucune berline en inventaire" is not a claim that something is in stock.
 */
function affirmed(reply: string, pattern: RegExp): string | undefined {
  for (const sentence of reply.split(/(?<=[.!?;])\s+|\n+/)) {
    const match = pattern.exec(sentence);
    if (match && !STOCK_NEGATION.test(sentence.slice(0, match.index))) return match[0];
  }
  return undefined;
}
