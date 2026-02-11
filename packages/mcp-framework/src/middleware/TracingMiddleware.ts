import { v4 as uuidv4 } from 'uuid';
import type {
  Middleware,
  RequestContext,
  NextFunction,
  ToolResponse,
  TracingConfig,
} from '../types.js';

/**
 * Tracing middleware - adds correlation IDs and timing to requests
 */
export class TracingMiddleware implements Middleware {
  public readonly name = 'TracingMiddleware';
  private readonly headerName: string;

  constructor(config: TracingConfig = {}) {
    this.headerName = (config.headerName || 'x-correlation-id').toLowerCase();
  }

  async execute(ctx: RequestContext, next: NextFunction): Promise<ToolResponse> {
    // Get or generate correlation ID
    const correlationId = ctx.headers[this.headerName] || uuidv4();
    const requestId = uuidv4();
    const startTime = performance.now();

    // Set tracing context
    ctx.tracing = {
      correlationId,
      requestId,
      startTime,
    };

    // Add correlation ID to response headers
    ctx.responseHeaders['x-correlation-id'] = correlationId;
    ctx.responseHeaders['x-request-id'] = requestId;

    // Update logger with tracing context
    ctx.logger = ctx.logger.child({
      correlationId,
      requestId,
    });

    try {
      const result = await next();

      // Calculate duration
      ctx.tracing.duration = performance.now() - startTime;

      return result;
    } catch (error) {
      // Calculate duration even on error
      ctx.tracing.duration = performance.now() - startTime;
      throw error;
    }
  }
}
