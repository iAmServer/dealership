import { INTEGRATION_PROVIDERS, SUPPORTED_LOCALES } from '@dealership/config';
import { describe, expect, it } from 'vitest';
import en from '../messages/en.json';
import frCA from '../messages/fr-CA.json';

const catalogs: Record<(typeof SUPPORTED_LOCALES)[number], unknown> = { en, 'fr-CA': frCA };

function keyPaths(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('message catalogs', () => {
  const reference = keyPaths(en).sort();

  it.each(SUPPORTED_LOCALES)('%s has exactly the same keys as en', (locale) => {
    expect(keyPaths(catalogs[locale]).sort()).toEqual(reference);
  });

  it.each(SUPPORTED_LOCALES)('%s has no empty strings', (locale) => {
    const empty = keyPaths(catalogs[locale]).filter((path) => {
      const leaf = path
        .split('.')
        .reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], catalogs[locale]);
      return typeof leaf === 'string' && leaf.trim() === '';
    });
    expect(empty).toEqual([]);
  });

  it('labels every integration credential field', () => {
    const fields = INTEGRATION_PROVIDERS.flatMap((p) => p.credentialFields.map((f) => f.name));
    const labels = Object.keys(en.Settings.credential);
    expect(fields.filter((name) => !labels.includes(name))).toEqual([]);
  });
});
