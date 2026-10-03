import type { Locale } from '@dealership/types';

/**
 * A published prompt. Text is never edited in place: a change is a new version,
 * so every AIRun can say exactly which wording produced it. A test pins each
 * version's hash.
 */
export interface PromptVersion {
  id: string;
  version: number;
  /** `{name}` placeholders; every one must be supplied when rendering. */
  text: string;
}

export class PromptVariableError extends Error {
  constructor(prompt: string, variable: string) {
    super(`Prompt ${prompt} needs a value for {${variable}}`);
    this.name = 'PromptVariableError';
  }
}

/** `orchestrator.router@v1`, as stored on runs. */
export const promptRef = (prompt: Pick<PromptVersion, 'id' | 'version'>) =>
  `${prompt.id}@v${prompt.version}`;

export function renderPrompt(prompt: PromptVersion, variables: Record<string, string>): string {
  return prompt.text.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = variables[name];
    if (value === undefined) throw new PromptVariableError(promptRef(prompt), name);
    return value;
  });
}

/**
 * System prompts are written in English; the reply language is set explicitly
 * (SPEC §46, ADR-0007). French means Canadian French, not a word-for-word translation.
 */
export function languageInstruction(locale: Locale): string {
  return locale === 'fr-CA'
    ? [
        'Respond in French as spoken in Canada (Canadian French register), whatever language the context or documents are in.',
        'Use Québec/Acadian usage and vocabulary where it differs from France, write amounts as "1 234,56 $" and times as "14 h 30", and use "vous" unless the customer clearly prefers "tu".',
        'Do not translate brand, model or trim names.',
      ].join(' ')
    : 'Respond in English, whatever language the context or documents are in. Write amounts as "$1,234.56".';
}
