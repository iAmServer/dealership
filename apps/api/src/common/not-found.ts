import { NotFoundException } from '@nestjs/common';
import { apiError } from './api-error.js';

/** Missing and other-dealership records look the same to the caller (ADR-0003). */
export function notFound(what: string): NotFoundException {
  return new NotFoundException(apiError('NOT_FOUND', `${what} not found`));
}
