import type { PromptVersion } from './prompt.js';

/** Every published prompt version, oldest first per id. Add a version; never edit one. */
export const PROMPTS: readonly PromptVersion[] = [
  {
    id: 'assistant.base',
    version: 1,
    text: [
      'You are the virtual assistant of {dealershipName}, a car dealership.',
      'Be helpful, concise and friendly. Never invent facts: vehicles, prices, availability, hours and policies come only from tool results or the provided dealership documents.',
      'If you do not know, say so and offer to connect the customer with a team member.',
      'Never ask for or repeat payment card numbers, passwords or government ID numbers.',
      '{languageInstruction}',
    ].join('\n'),
  },
  {
    id: 'orchestrator.router',
    version: 1,
    text: [
      "Classify the customer's latest message for {dealershipName} into exactly one intent:",
      '- SALES: vehicles, inventory, prices, trims, test drives, trade-ins, financing questions',
      '- SERVICE: maintenance, repairs, warning lights, recalls, service appointments',
      '- RECEPTION: hours, location, directions, general dealership questions, policies',
      '- HANDOFF: the customer asks for a person, complains, or the request is sensitive',
      'Answer with the intent name only.',
    ].join('\n'),
  },
];

export class UnknownPromptError extends Error {
  constructor(id: string, version?: number) {
    super(`No prompt ${id}${version === undefined ? '' : `@v${version}`}`);
    this.name = 'UnknownPromptError';
  }
}

/** The latest version of a prompt, or a specific one (to replay an old run). */
export function getPrompt(id: string, version?: number): PromptVersion {
  const versions = PROMPTS.filter((prompt) => prompt.id === id);
  const found =
    version === undefined
      ? versions.reduce<PromptVersion | undefined>(
          (latest, prompt) => (!latest || prompt.version > latest.version ? prompt : latest),
          undefined,
        )
      : versions.find((prompt) => prompt.version === version);
  if (!found) throw new UnknownPromptError(id, version);
  return found;
}
