import { describe, expect, it } from 'vitest';
import { detectLanguage } from '../language/detect-language.js';
import { cleanText } from './clean-text.js';
import { prepareDocument } from './prepare-document.js';
import { makeDocx, makePdf, utf8 } from './test-files.test-helper.js';

describe('cleanText', () => {
  it('normalizes whitespace, control characters and Unicode', () => {
    const decomposed = 'Garantie étendue';
    expect(cleanText(`  Line\tone  \r\n\n\n\nLine\u00a0two\u0007\n${decomposed} `)).toBe(
      'Line one\n\nLine two\nGarantie étendue',
    );
  });
});

describe('detectLanguage', () => {
  it('tells English from Canadian French', () => {
    expect(
      detectLanguage(
        'Our service department is open from Monday to Friday, and you can book online.',
      ),
    ).toBe('en');
    expect(
      detectLanguage(
        'Notre service après-vente est ouvert du lundi au vendredi et vous pouvez réserver en ligne.',
      ),
    ).toBe('fr-CA');
  });

  it('returns undefined when the text is too short or too mixed', () => {
    expect(detectLanguage('Nissan Rogue SV')).toBeUndefined();
    expect(detectLanguage('the car est pour le client and the warranty')).toBeUndefined();
  });
});

describe('prepareDocument', () => {
  it('reads a PDF page by page and keeps the page number on each chunk', async () => {
    const prepared = await prepareDocument({
      type: 'PDF',
      fileName: 'warranty_policy.pdf',
      data: makePdf([
        'Every new vehicle includes a basic warranty for the first three years.',
        'The powertrain is covered for five years.',
      ]),
    });
    expect(prepared.title).toBe('warranty policy');
    expect(prepared.language).toBe('en');
    expect(prepared.chunks.map((c) => [c.page, c.text])).toEqual([
      [1, 'Every new vehicle includes a basic warranty for the first three years.'],
      [2, 'The powertrain is covered for five years.'],
    ]);
  });

  it('reads DOCX files', async () => {
    const prepared = await prepareDocument({
      type: 'DOCX',
      fileName: 'politique.docx',
      title: 'Politique du service',
      data: await makeDocx([
        'Le service est ouvert du lundi au vendredi.',
        'Vous pouvez prendre rendez-vous en ligne avec nous.',
      ]),
    });
    expect(prepared).toMatchObject({ title: 'Politique du service', language: 'fr-CA' });
    expect(prepared.chunks[0]?.text).toContain('Le service est ouvert');
  });

  it('keeps each FAQ question with its answer, from text or JSON', async () => {
    const fromText = await prepareDocument({
      type: 'FAQ',
      fileName: 'faq.txt',
      data: utf8(
        'Q: Do you take trade-ins?\nA: Yes, we appraise every trade-in for free.\n\nQ: Are you open Sundays?\nA: No, we are closed on Sundays.',
      ),
    });
    expect(fromText.chunks.map((c) => c.text)).toEqual([
      'Do you take trade-ins?\nYes, we appraise every trade-in for free.',
      'Are you open Sundays?\nNo, we are closed on Sundays.',
    ]);
    const fromJson = await prepareDocument({
      type: 'FAQ',
      fileName: 'faq.json',
      data: utf8(JSON.stringify([{ question: 'Q1?', answer: 'A1.' }])),
    });
    expect(fromJson.chunks.map((c) => c.text)).toEqual(['Q1?\nA1.']);
    await expect(
      prepareDocument({ type: 'FAQ', fileName: 'faq.txt', data: utf8('just some text') }),
    ).rejects.toThrow(/question\/answer/);
  });

  it('splits long text into overlapping chunks at natural boundaries', async () => {
    const paragraph = (n: number) =>
      `Paragraph ${n}. ` +
      'The dealership offers financing and leasing for new and used vehicles. '.repeat(6);
    const prepared = await prepareDocument({
      type: 'TEXT',
      fileName: 'financing.txt',
      data: utf8([1, 2, 3, 4, 5].map(paragraph).join('\n\n')),
      chunkOptions: { chunkSize: 600, chunkOverlap: 80 },
    });
    expect(prepared.chunks.length).toBeGreaterThan(2);
    expect(prepared.chunks.every((c) => c.text.length <= 600)).toBe(true);
    expect(prepared.chunks.map((c) => c.index)).toEqual(prepared.chunks.map((_, i) => i));
    expect(prepared.chunks[0]?.tokenCount).toBe(Math.ceil(prepared.chunks[0]!.text.length / 4));
  });

  it('tags chunks by language in a bilingual document, unless an admin overrides it', async () => {
    const data = utf8(
      'Our showroom is open from Monday to Saturday and we are happy to help you.\n\n' +
        'Notre salle de montre est ouverte du lundi au samedi et nous sommes heureux de vous aider.',
    );
    const detected = await prepareDocument({
      type: 'TEXT',
      fileName: 'hours.txt',
      data,
      chunkOptions: { chunkSize: 100, chunkOverlap: 0 },
    });
    expect(detected.chunks.map((c) => c.language)).toEqual(['en', 'fr-CA']);
    const overridden = await prepareDocument({
      type: 'TEXT',
      fileName: 'hours.txt',
      data,
      languageOverride: 'fr-CA',
      chunkOptions: { chunkSize: 100, chunkOverlap: 0 },
    });
    expect(overridden.chunks.every((c) => c.language === 'fr-CA')).toBe(true);
  });

  it('gives the same hash to the same content and rejects empty documents', async () => {
    const a = await prepareDocument({
      type: 'TEXT',
      fileName: 'a.txt',
      data: utf8('Same  text\n'),
    });
    const b = await prepareDocument({ type: 'TEXT', fileName: 'b.txt', data: utf8('Same text') });
    expect(a.contentHash).toBe(b.contentHash);
    await expect(
      prepareDocument({ type: 'TEXT', fileName: 'empty.txt', data: utf8('  \n ') }),
    ).rejects.toThrow(/No text/);
  });
});
