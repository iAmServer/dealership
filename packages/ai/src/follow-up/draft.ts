import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import type { Locale } from '@dealership/types';
import { getPrompt } from '../prompts/library.js';
import { languageInstruction, renderPrompt } from '../prompts/prompt.js';

export interface FollowUpDraftRequest {
  dealershipName: string;
  locale: Locale;
  /** The rendered, approved template: what is sent if drafting fails or strays. */
  template: string;
  /** Plain facts the agent may use, e.g. "vehicle: 2026 Rogue SV". */
  details: string[];
}

const MAX_LENGTH = 320;
/** The opt-out instruction every message must keep (CASL). */
const OPT_OUT = /\b(STOP|ARR[ÊE]T)\b/;
/** Facts the agent must not add: amounts, links, phone numbers, emails. */
const NEW_FACTS = [/\$|\d+\s?\$/, /https?:\/\/|www\./i, /\+?\d[\d\s().-]{7,}\d/, /@/];

/**
 * The follow-up agent (SPEC §17, ADR-0006): personalizes an approved template. It
 * never decides whether to send. A draft that is too long, drops the opt-out,
 * or adds amounts, links or contact details the template didn't have is rejected,
 * and the template is sent instead.
 */
export async function draftFollowUp(
  model: BaseChatModel,
  request: FollowUpDraftRequest,
): Promise<{ text: string; drafted: boolean }> {
  const prompt = renderPrompt(getPrompt('follow-up.draft'), {
    dealershipName: request.dealershipName,
    details: request.details.join('; ') || 'none',
    languageInstruction: languageInstruction(request.locale),
    template: request.template,
  });
  try {
    const reply = await model.invoke([new SystemMessage(prompt), new HumanMessage('Write it.')]);
    const text = typeof reply.content === 'string' ? reply.content.trim() : '';
    return isSafeDraft(text, request.template)
      ? { text, drafted: true }
      : { text: request.template, drafted: false };
  } catch {
    return { text: request.template, drafted: false };
  }
}

export function isSafeDraft(draft: string, template: string): boolean {
  if (!draft || draft.length > MAX_LENGTH) return false;
  if (OPT_OUT.test(template) && !OPT_OUT.test(draft)) return false;
  return NEW_FACTS.every((pattern) => !pattern.test(draft) || pattern.test(template));
}
