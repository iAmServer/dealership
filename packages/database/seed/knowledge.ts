import type { Prisma } from '../src/index.js';

type Doc = Prisma.DocumentUncheckedCreateInput & { id: string };

/**
 * Knowledge source and document *records* for the demo dealership. Content is
 * not indexed until the ingestion pipeline exists (Stage 3.2), so everything
 * stays PENDING. Includes EN/FR pairs and single-language documents (SPEC §46).
 */
export function buildKnowledge(dealershipId: string, website: string) {
  const websiteSourceId = `${dealershipId}-source-website`;
  const docsSourceId = `${dealershipId}-source-documents`;

  const sources: (Prisma.KnowledgeSourceUncheckedCreateInput & { id: string })[] = [
    {
      id: websiteSourceId,
      dealershipId,
      type: 'WEBSITE',
      name: 'Dealership website',
      url: website,
      config: { allowedDomains: [new URL(website).hostname], maxDepth: 3, maxPages: 200 },
      documentCount: 6,
    },
    {
      id: docsSourceId,
      dealershipId,
      type: 'INTERNAL_DOCUMENT',
      name: 'Dealership policies',
      documentCount: 4,
    },
  ];

  const doc = (
    key: string,
    sourceId: string,
    title: string,
    language: 'en' | 'fr-CA',
    extra: Partial<Doc> = {},
  ): Doc => ({
    id: `${dealershipId}-doc-${key}`,
    dealershipId,
    knowledgeSourceId: sourceId,
    title,
    language,
    ...extra,
  });

  const hours = doc('hours-en', websiteSourceId, 'Hours and location', 'en', {
    url: `${website}/en/hours`,
  });
  const warranty = doc('warranty-en', websiteSourceId, 'Warranty coverage', 'en', {
    url: `${website}/en/warranty`,
  });
  const servicePolicy = doc('service-policy-en', docsSourceId, 'Service department policy', 'en');

  const documents: Doc[] = [
    hours,
    doc('hours-fr', websiteSourceId, 'Heures et emplacement', 'fr-CA', {
      url: `${website}/fr/heures`,
      translationOfId: hours.id,
    }),
    warranty,
    doc('warranty-fr', websiteSourceId, 'Couverture de garantie', 'fr-CA', {
      url: `${website}/fr/garantie`,
      translationOfId: warranty.id,
    }),
    doc('financing-en', websiteSourceId, 'Financing and leasing', 'en', {
      url: `${website}/en/financing`,
    }),
    doc('trade-in-en', websiteSourceId, 'Trading in your vehicle', 'en', {
      url: `${website}/en/trade-in`,
    }),
    servicePolicy,
    doc('service-policy-fr', docsSourceId, 'Politique du service après-vente', 'fr-CA', {
      translationOfId: servicePolicy.id,
    }),
    doc('returns-en', docsSourceId, 'Return and exchange policy', 'en'),
    doc('test-drive-fr', docsSourceId, 'Réserver un essai routier', 'fr-CA'),
  ];

  return { sources, documents };
}
