const FRENCH = new Set(
  'le la les des du de un une et est sont pour avec dans sur au aux vous nous votre notre nos vos que qui pas ne plus être avez sera'.split(
    ' ',
  ),
);
const ENGLISH = new Set(
  'the and is are for with in on of to you we your our this that not be have will from at by an it'.split(
    ' ',
  ),
);

export type DetectedLanguage = 'en' | 'fr-CA';

/**
 * Small, dependency-free English/French detector based on very common words.
 * Returns undefined when the text is too short or too mixed to tell; callers then
 * use the source's language or an admin override (SPEC §46).
 */
export function detectLanguage(text: string): DetectedLanguage | undefined {
  const words =
    text
      .toLowerCase()
      .normalize('NFC')
      .match(/[a-zàâçéèêëîïôûùüÿœæ']+/g) ?? [];
  let french = 0;
  let english = 0;
  for (const word of words) {
    if (FRENCH.has(word)) french++;
    if (ENGLISH.has(word)) english++;
  }
  const accents = (text.match(/[àâçéèêëîïôûùœ]/gi) ?? []).length;
  french += accents / 4;
  const total = french + english;
  if (total < 3) return undefined;
  if (french / total >= 0.65) return 'fr-CA';
  if (english / total >= 0.65) return 'en';
  return undefined;
}
