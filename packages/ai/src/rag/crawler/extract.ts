import { parseHTML } from 'linkedom';
import { cleanText } from '../ingestion/clean-text.js';
import type { DetectedLanguage } from '../language/detect-language.js';
import { normalizeUrl } from './url.js';

export interface ExtractedPage {
  title: string;
  /** From `<html lang>`; undefined when missing or neither English nor French. */
  language?: DetectedLanguage;
  text: string;
  /** Every link on the page, navigation included, normalized and absolute. */
  links: string[];
  /** `hreflang` versions of this page in other languages. */
  alternates: string[];
  canonical?: string;
  /** `<meta name="robots">` asks not to index this page / not to follow its links. */
  noindex: boolean;
  nofollow: boolean;
}

/** Chrome, not content: menus, banners, footers, forms, scripts, hidden elements. */
const BOILERPLATE = [
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'canvas',
  'iframe',
  'nav',
  'header',
  'footer',
  'aside',
  'form',
  'dialog',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[role="dialog"]',
  '[aria-hidden="true"]',
  '[hidden]',
  '[id*="cookie" i]',
  '[class*="cookie" i]',
].join(',');

const BLOCK =
  /^(ADDRESS|ARTICLE|BLOCKQUOTE|BR|DD|DIV|DL|DT|FIGCAPTION|FIGURE|H[1-6]|HR|LI|MAIN|OL|P|PRE|SECTION|TABLE|TBODY|THEAD|TFOOT|TR|UL)$/;

export function languageFromTag(tag: string | null | undefined): DetectedLanguage | undefined {
  const primary = tag?.trim().toLowerCase().split(/[-_]/)[0];
  if (primary === 'en') return 'en';
  if (primary === 'fr') return 'fr-CA';
  return undefined;
}

/** The slice of the DOM used here (this package has no DOM lib). */
interface DomNode {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<DomNode>;
}

interface DomElement extends DomNode {
  getAttribute(name: string): string | null;
  remove(): void;
}

interface DomDocument {
  documentElement: DomElement | null;
  body: DomElement | null;
  querySelector(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
}

/** Text with line breaks where the browser would put them, and table cells kept apart. */
function blockText(node: DomNode): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  if (node.nodeType !== 1) return '';
  const inner = Array.from(node.childNodes, blockText).join('');
  if (node.nodeName === 'TD' || node.nodeName === 'TH') return `${inner} | `;
  return BLOCK.test(node.nodeName) ? `\n${inner}\n` : inner;
}

function metaRobots(document: DomDocument): string {
  return Array.from(document.querySelectorAll('meta[name="robots" i]'))
    .map((meta) => meta.getAttribute('content') ?? '')
    .join(',')
    .toLowerCase();
}

/** Readable content and links of a rendered page (SPEC §23). */
export function extractPage(html: string, pageUrl: string): ExtractedPage {
  const document = parseHTML(html).document as unknown as DomDocument;
  const absolute = (href: string | null) => (href ? normalizeUrl(href, pageUrl) : undefined);
  const defined = (urls: (string | undefined)[]) => [
    ...new Set(urls.filter((url): url is string => !!url)),
  ];

  const robots = metaRobots(document);
  const links = defined(
    Array.from(document.querySelectorAll('a[href]'))
      .filter((a) => !/\bnofollow\b/i.test(a.getAttribute('rel') ?? ''))
      .map((a) => absolute(a.getAttribute('href'))),
  );
  const alternates = defined(
    Array.from(document.querySelectorAll('link[rel~="alternate" i][hreflang]'))
      .filter((link) => languageFromTag(link.getAttribute('hreflang')))
      .map((link) => absolute(link.getAttribute('href'))),
  ).filter((url) => url !== normalizeUrl(pageUrl));
  const canonical = absolute(
    document.querySelector('link[rel~="canonical" i]')?.getAttribute('href') ?? null,
  );
  const title =
    cleanText(document.querySelector('title')?.textContent ?? '') ||
    cleanText(document.querySelector('h1')?.textContent ?? '');

  for (const element of Array.from(document.querySelectorAll(BOILERPLATE))) element.remove();
  const root =
    document.querySelector('main, [role="main"]') ??
    (document.querySelectorAll('article').length === 1
      ? document.querySelector('article')
      : null) ??
    document.body;

  return {
    title,
    language: languageFromTag(document.documentElement?.getAttribute('lang')),
    text: root ? cleanText(blockText(root).replace(/ \| \n/g, '\n')) : '',
    links,
    alternates,
    canonical,
    noindex: /\b(noindex|none)\b/.test(robots),
    nofollow: /\b(nofollow|none)\b/.test(robots),
  };
}
