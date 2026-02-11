import { FrameworkError } from './FrameworkError.js';

/**
 * Rate limit error - thrown when rate limit is exceeded
 */
export class RateLimitError extends FrameworkError {
  public readonly retryAfterMs: number;

  constructor(
    message: string = 'Rate limit exceeded',
    retryAfterMs: number = 60000,
    correlationId?: string
  ) {
    super(
      message,
      'RATE_LIMIT_EXCEEDED',
      429,
      { retryAfterMs },
      correlationId
    );
    this.name = 'RateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}
