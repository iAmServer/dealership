/** Orpheus reads at most this many characters per request (ADR-0011). */
export const MAX_SPEECH_CHARS = 200;

/**
 * The reply as it is said: markdown marks, bullets and table rules removed, a
 * table row read as a sentence.
 */
export function speakableText(markdown: string): string {
  return markdown
    .split('\n')
    .filter((line) => !/^\s*\|?\s*:?-{3,}/.test(line))
    .map((line) =>
      line
        .replace(
          /^\s*\|(.*)\|\s*$/,
          (_, cells: string) =>
            `${cells
              .split('|')
              .map((c) => c.trim())
              .filter(Boolean)
              .join(', ')}.`,
        )
        .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
        .replace(/\*\*|__|`/g, '')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim(),
    )
    .filter(Boolean)
    .map((line) => (/[.!?:;…]$/.test(line) ? line : `${line}.`))
    .join(' ');
}

/** Sentences of at most 200 characters; a longer sentence is cut at a comma, else a space. */
export function speechPieces(text: string, max = MAX_SPEECH_CHARS): string[] {
  // A sentence ends at punctuation followed by a space: "$275.72" and "9.99%" stay whole.
  const sentences = speakableText(text).split(/(?<=[.!?…]["”»)]?)\s+/);
  const pieces: string[] = [];
  for (const sentence of sentences.map((s) => s.trim()).filter(Boolean)) {
    let rest = sentence;
    while (rest.length > max) {
      const window = rest.slice(0, max);
      const cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '));
      const at =
        cut > max / 3 ? cut + 1 : window.lastIndexOf(' ') > 0 ? window.lastIndexOf(' ') : max;
      pieces.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) pieces.push(rest);
  }
  return pieces;
}
