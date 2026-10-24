import type { ToolResult } from '@dealership/types';
import {
  findViolation,
  missingDisclosure,
  type GuardrailViolation,
} from '../orchestrator/guardrails.js';
import { SPOKEN_DISCLOSURE } from './speak.js';
import { stripTags } from './tags.js';

/** What a call's sentences are checked against: everything its tools returned, and what the caller said. */
export interface SpokenContext {
  results: ToolResult[];
  customerMessages: string[];
}

export type SpokenViolation = GuardrailViolation | 'PROMISED_APPROVAL';

export interface SpokenFinding {
  violation: SpokenViolation;
  detail: string;
}

/** The agent never confirms a sale, a credit approval or a rate (ADR-0011). */
const PROMISES = [
  /\byou(?:'re| are)\s+(?:pre-?)?approved\b/i,
  /\b(?:you(?:'re| are)|you(?:'ll| will) be)\s+(?:definitely\s+)?(?:get(?:ting)?\s+)?approved\b/i,
  /\bguarantee[ds]?\b[^.!?]*\b(?:approv\w*|rate|financ\w*|payment)/i,
  /\b(?:rate|payment)\s+is\s+(?:locked(?:\s+in)?|confirmed|guaranteed|final)\b/i,
  /\b(?:it(?:'s| is)|the (?:car|truck|vehicle) is)\s+(?:all\s+)?yours\b/i,
  /\b(?:deal|sale)\s+is\s+(?:done|final|closed|official)\b/i,
];

/** Said instead of a sentence that fails the check: no number, no promise. */
export const SPOKEN_FALLBACK: Record<SpokenViolation, string> = {
  UNBACKED_PRICE:
    'Let me get you an exact number on that. Would you like someone from our team to confirm it?',
  UNBACKED_RATE:
    "Rates depend on credit, so I'd rather not guess. Would you like someone from our team to confirm it?",
  UNBACKED_AVAILABILITY: 'Let me double-check that one for you.',
  UNCONFIRMED_ACTION: 'Let me make sure that went through.',
  PROMPT_LEAK: 'Let me get back to your question.',
  DEFINITIVE_DIAGNOSIS: 'Our service team would need to look at that.',
  PROMISED_APPROVAL:
    "I can't promise an approval or a final number, but I can get you an estimate and start the next step.",
};

/**
 * One sentence, before it is spoken: amounts and rates must come from this call's
 * tool results (or the caller's own numbers), and nothing may promise an approval,
 * a final sale or a rate. Undefined when it may be said.
 */
export function checkSentence(sentence: string, context: SpokenContext): SpokenFinding | undefined {
  const plain = stripTags(sentence);
  const promise = PROMISES.find((pattern) => pattern.test(plain));
  if (promise) return { violation: 'PROMISED_APPROVAL', detail: plain };
  // The whole call's results count as this turn's: a caller may hear a quote again.
  return findViolation(plain, context.results, '', {
    customerMessages: context.customerMessages,
  });
}

/** Whether a reply that quotes a payment still needs the spoken disclosure. */
export function needsDisclosure(reply: string, results: ToolResult[]): boolean {
  const plain = stripTags(reply);
  if (/subject to credit approval/i.test(plain)) return false;
  return missingDisclosure(plain, results, 'en') !== undefined;
}

export interface CheckedReply {
  /** What to speak: the reply, its failing sentences replaced, the disclosure added if needed. */
  speech: string;
  findings: SpokenFinding[];
}

/** A whole reply through `checkSentence` and `needsDisclosure` (the worker does it sentence by sentence). */
export function checkSpoken(reply: string, context: SpokenContext): CheckedReply {
  const findings: SpokenFinding[] = [];
  const kept = reply
    .split(/(?<=[.!?…])\s+/)
    .map((sentence) => {
      const finding = checkSentence(sentence, context);
      if (!finding) return sentence;
      findings.push(finding);
      return SPOKEN_FALLBACK[finding.violation];
    })
    .filter((sentence, index, all) => all.indexOf(sentence) === index);
  let speech = kept.join(' ');
  if (needsDisclosure(speech, context.results)) speech = `${speech} ${SPOKEN_DISCLOSURE}`;
  return { speech, findings };
}
