import { describe, expect, it } from 'vitest';
import { detectFormat } from './upload-format.js';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('detectFormat', () => {
  it('accepts files whose content matches their extension', () => {
    expect(detectFormat('INTERNAL_DOCUMENT', 'policy.PDF', bytes('%PDF-1.4 …'))).toBe('PDF');
    expect(detectFormat('DOCX', 'policy.docx', bytes('PK\u0003\u0004…'))).toBe('DOCX');
    expect(detectFormat('TEXT', 'notes.md', bytes('# Hours'))).toBe('TEXT');
    expect(detectFormat('FAQ', 'faq.json', bytes('[{"question":"q","answer":"a"}]'))).toBe('FAQ');
  });

  it('refuses mismatched, binary or unknown files', () => {
    expect(() => detectFormat('PDF', 'fake.pdf', bytes('not a pdf'))).toThrow(/PDF, Word/);
    expect(() => detectFormat('TEXT', 'binary.txt', new Uint8Array([72, 0, 73]))).toThrow();
    expect(() => detectFormat('TEXT', 'image.png', bytes('png'))).toThrow();
    expect(() => detectFormat('FAQ', 'faq.pdf', bytes('%PDF'))).toThrow(/FAQ sources/);
  });
});
