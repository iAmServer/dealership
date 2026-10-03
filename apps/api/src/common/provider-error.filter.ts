import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common';
import {
  DealershipProviderError,
  type DealershipProviderErrorCode,
} from '@dealership/integrations';
import type { ApiErrorCode } from '@dealership/types';
import type { Response } from 'express';
import { apiError } from './api-error.js';

const MAPPING: Record<DealershipProviderErrorCode, [HttpStatus, ApiErrorCode]> = {
  NOT_FOUND: [HttpStatus.NOT_FOUND, 'NOT_FOUND'],
  CONFLICT: [HttpStatus.CONFLICT, 'CONFLICT'],
  INVALID_REQUEST: [HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED'],
  UNAVAILABLE: [HttpStatus.SERVICE_UNAVAILABLE, 'PROVIDER_UNAVAILABLE'],
  NOT_IMPLEMENTED: [HttpStatus.NOT_IMPLEMENTED, 'NOT_IMPLEMENTED'],
};

/** Turns provider errors into the API's `{ code, message }` responses. */
@Catch(DealershipProviderError)
export class ProviderErrorFilter implements ExceptionFilter<DealershipProviderError> {
  catch(error: DealershipProviderError, host: ArgumentsHost): void {
    const [status, code] = MAPPING[error.code];
    host.switchToHttp().getResponse<Response>().status(status).json(apiError(code, error.message));
  }
}
