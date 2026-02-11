import { FrameworkError } from './FrameworkError.js';

/**
 * Validation error - thrown when input validation fails
 */
export class ValidationError extends FrameworkError {
  public readonly validationErrors: Array<{ path: string; message: string }>;

  constructor(
    message: string = 'Validation failed',
    validationErrors: Array<{ path: string; message: string }> = [],
    correlationId?: string
  ) {
    super(message, 'VALIDATION_FAILED', 400, { validationErrors }, correlationId);
    this.name = 'ValidationError';
    this.validationErrors = validationErrors;
  }
}
