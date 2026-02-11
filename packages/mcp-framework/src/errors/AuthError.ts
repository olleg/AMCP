import { FrameworkError } from './FrameworkError.js';

/**
 * Authentication error - thrown when authentication fails
 */
export class AuthError extends FrameworkError {
  constructor(
    message: string = 'Authentication failed',
    details?: Record<string, unknown>,
    correlationId?: string
  ) {
    super(message, 'AUTH_FAILED', 401, details, correlationId);
    this.name = 'AuthError';
  }
}
