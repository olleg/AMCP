import type {
  Middleware,
  RequestContext,
  NextFunction,
  ToolResponse,
} from '../types.js';
import { FrameworkError } from '../errors/FrameworkError.js';

/**
 * Error handler middleware - catches errors and normalizes responses
 */
export class ErrorHandlerMiddleware implements Middleware {
  public readonly name = 'ErrorHandlerMiddleware';
  private readonly includeStack: boolean;

  constructor(options: { includeStack?: boolean } = {}) {
    this.includeStack = options.includeStack ?? process.env.NODE_ENV !== 'production';
  }

  async execute(ctx: RequestContext, next: NextFunction): Promise<ToolResponse> {
    try {
      return await next();
    } catch (error) {
      return this.handleError(error, ctx);
    }
  }

  private handleError(error: unknown, ctx: RequestContext): ToolResponse {
    // Handle framework errors
    if (error instanceof FrameworkError) {
      ctx.logger.error('Framework error', {
        code: error.code,
        statusCode: error.statusCode,
        message: error.message,
        details: error.details,
      });

      return this.createErrorResponse(
        error.message,
        error.code,
        error.correlationId || ctx.tracing?.correlationId,
        error.details
      );
    }

    // Handle standard errors
    if (error instanceof Error) {
      ctx.logger.error('Unhandled error', {
        message: error.message,
        stack: this.includeStack ? error.stack : undefined,
      });

      return this.createErrorResponse(
        error.message,
        'INTERNAL_ERROR',
        ctx.tracing?.correlationId,
        this.includeStack ? { stack: error.stack } : undefined
      );
    }

    // Handle unknown errors
    ctx.logger.error('Unknown error', { error: String(error) });

    return this.createErrorResponse(
      'An unknown error occurred',
      'UNKNOWN_ERROR',
      ctx.tracing?.correlationId
    );
  }

  private createErrorResponse(
    message: string,
    code: string,
    correlationId?: string,
    details?: Record<string, unknown>
  ): ToolResponse {
    const errorData = {
      error: {
        message,
        code,
        correlationId,
        ...details,
      },
    };

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(errorData, null, 2),
        },
      ],
      isError: true,
    };
  }
}
