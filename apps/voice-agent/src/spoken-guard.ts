import {
  checkSentence,
  hasTags,
  needsDisclosure,
  prepareSpeech,
  SPOKEN_DISCLOSURE,
  SPOKEN_FALLBACK,
  stripTags,
  type SpokenContext,
  type SpokenFinding,
} from '@dealership/ai';
import type { llm } from '@livekit/agents';

type Chunk = llm.ChatChunk | string | symbol;

/** A sentence ends at punctuation followed by a space: "$275.72" and "9.99%" stay whole. */
const SENTENCE_END = /[.!?…]["”»)]?\s+/;

/**
 * The model's reply, checked one sentence at a time before anyone hears it
 * (ADR-0011): a sentence with a number no tool returned, or a promise of approval,
 * is replaced; at most one vocal tag per reply; a quoted payment always ends with
 * the disclosure. Tool calls pass through untouched.
 */
export function spokenGuard(
  context: () => SpokenContext,
  onFinding: (finding: SpokenFinding) => void = () => {},
): TransformStream<Chunk, Chunk> {
  let buffer = '';
  let said = '';
  let tagged = false;
  const fallbacks = new Set<string>();

  const sentence = (raw: string): string => {
    const finding = checkSentence(raw, context());
    if (finding) {
      onFinding(finding);
      const fallback = SPOKEN_FALLBACK[finding.violation];
      // Say a fallback once per reply, however many sentences failed.
      if (fallbacks.has(fallback)) return '';
      fallbacks.add(fallback);
      return `${fallback} `;
    }
    const trailing = /\s*$/.exec(raw)?.[0] || ' ';
    const prepared = tagged ? stripTags(raw) : prepareSpeech(raw);
    tagged ||= hasTags(prepared);
    return prepared ? `${prepared}${trailing}` : '';
  };

  const complete = (controller: TransformStreamDefaultController<Chunk>) => {
    for (let match = SENTENCE_END.exec(buffer); match; match = SENTENCE_END.exec(buffer)) {
      const end = match.index + match[0].length;
      emit(controller, sentence(buffer.slice(0, end)));
      buffer = buffer.slice(end);
    }
  };

  const rest = (controller: TransformStreamDefaultController<Chunk>) => {
    if (buffer.trim()) emit(controller, sentence(buffer));
    buffer = '';
  };

  const emit = (controller: TransformStreamDefaultController<Chunk>, text: string) => {
    if (!text) return;
    said += text;
    controller.enqueue(text);
  };

  return new TransformStream<Chunk, Chunk>({
    transform(chunk, controller) {
      if (typeof chunk === 'string') {
        buffer += chunk;
        return complete(controller);
      }
      if (typeof chunk === 'symbol') {
        // A flush marker: what's buffered goes out first.
        rest(controller);
        return controller.enqueue(chunk);
      }
      const content = chunk.delta?.content;
      if (content) {
        buffer += content;
        complete(controller);
      }
      if (chunk.delta?.toolCalls?.length || chunk.usage) {
        rest(controller);
        controller.enqueue({
          ...chunk,
          delta: chunk.delta && { ...chunk.delta, content: undefined },
        });
      }
    },
    flush(controller) {
      rest(controller);
      if (said.trim() && needsDisclosure(said, context().results))
        emit(controller, `${/\s$/.test(said) ? '' : ' '}${SPOKEN_DISCLOSURE}`);
    },
  });
}
