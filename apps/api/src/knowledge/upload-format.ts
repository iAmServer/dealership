import { BadRequestException } from '@nestjs/common';
import type { DocumentFormat, KnowledgeSourceType } from '@dealership/database';
import { apiError } from '../common/api-error.js';

export { MAX_UPLOAD_BYTES } from '@dealership/config';

const startsWith = (bytes: Uint8Array, signature: string) =>
  signature.split('').every((char, i) => bytes[i] === char.charCodeAt(0));

/** Text must be valid UTF-8 without NUL bytes, so binaries renamed to .txt are refused. */
function isText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function unsupported(message: string): BadRequestException {
  return new BadRequestException(apiError('UNSUPPORTED_FILE', message));
}

/**
 * Picks how a file is read from its source, extension and content. FAQ sources
 * take text or JSON question lists; other sources take PDF, Word (.docx) or text.
 * The content check stops a file pretending to be another type.
 */
export function detectFormat(
  sourceType: KnowledgeSourceType,
  fileName: string,
  bytes: Uint8Array,
): DocumentFormat {
  const extension = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (sourceType === 'FAQ') {
    if (['txt', 'md', 'json'].includes(extension) && isText(bytes)) return 'FAQ';
    throw unsupported('FAQ sources take .txt, .md or .json files');
  }
  if (extension === 'pdf' && startsWith(bytes, '%PDF')) return 'PDF';
  if (extension === 'docx' && startsWith(bytes, 'PK')) return 'DOCX';
  if (['txt', 'md'].includes(extension) && isText(bytes)) return 'TEXT';
  throw unsupported('Upload a PDF, Word (.docx), .txt or .md file');
}
