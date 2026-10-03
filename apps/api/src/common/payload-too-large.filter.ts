import { ArgumentsHost, Catch, ExceptionFilter, PayloadTooLargeException } from '@nestjs/common';
import type { Response } from 'express';
import { apiError } from './api-error.js';

/** Multer's size limit raises Nest's default 413; give it the API's error shape. */
@Catch(PayloadTooLargeException)
export class PayloadTooLargeFilter implements ExceptionFilter<PayloadTooLargeException> {
  catch(exception: PayloadTooLargeException, host: ArgumentsHost): void {
    const body = exception.getResponse();
    const hasCode = typeof body === 'object' && body !== null && 'code' in body;
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(413)
      .json(hasCode ? body : apiError('FILE_TOO_LARGE', 'The upload is too large'));
  }
}
