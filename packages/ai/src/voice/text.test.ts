import { describe, expect, it } from 'vitest';
import { speakableText, speechPieces } from './text.js';

describe('speech text', () => {
  it('reads markdown as speech: no marks, bullets or table rules', () => {
    expect(
      speakableText(
        [
          'Here are **two** options:',
          '- 2026 Kicks SV, $151 biweekly',
          '| Model | Payment |',
          '| --- | --- |',
          '| Sentra S | $160 |',
          'See [our hours](https://x.test).',
        ].join('\n'),
      ),
    ).toBe(
      'Here are two options: 2026 Kicks SV, $151 biweekly. Model, Payment. Sentra S, $160. See our hours.',
    );
  });

  it('cuts sentences of at most 200 characters, keeping amounts and rates whole', () => {
    expect(speechPieces('It is $275.72 biweekly at 9.99% APR. Want to book? Sure!')).toEqual([
      'It is $275.72 biweekly at 9.99% APR.',
      'Want to book?',
      'Sure!',
    ]);
    const long = `${'word '.repeat(30)}then, ${'more '.repeat(30)}end.`;
    const pieces = speechPieces(long);
    expect(pieces.every((piece) => piece.length <= 200)).toBe(true);
    expect(pieces.join(' ').replace(/\s+/g, ' ')).toBe(long.replace(/\s+/g, ' ').trim());
  });
});
