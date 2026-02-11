import type { z } from 'zod';
import type {
  Middleware,
  RequestContext,
  NextFunction,
  ToolResponse,
} from '../types.js';
import { ValidationError } from '../errors/ValidationError.js';

/**
 * Validation middleware factory - creates middleware that validates input against a Zod schema
 * Note: This is typically applied per-tool, not globally
 */
export function createValidationMiddleware(
  schema: z.ZodType<unknown>
): Middleware {
  return {
    name: 'ValidationMiddleware',
    async execute(ctx: RequestContext, next: NextFunction): Promise<ToolResponse> {
      const result = schema.safeParse(ctx.params);

      if (!result.success) {
        const errors = result.error.errors.map((err) => ({
          path: err.path.join('.'),
          message: err.message,
        }));

        ctx.logger.warn('Validation failed', {
          tool: ctx.toolName,
          errors,
        });

        throw new ValidationError(
          'Input validation failed',
          errors,
          ctx.tracing?.correlationId
        );
      }

      // Replace params with validated/transformed data
      ctx.params = result.data;

      return next();
    },
  };
}

/**
 * Validation middleware class - validates all inputs have required fields
 * This is a basic global validator that checks for common issues
 */
export class ValidationMiddleware implements Middleware {
  public readonly name = 'ValidationMiddleware';

  async execute(ctx: RequestContext, next: NextFunction): Promise<ToolResponse> {
    // Basic validation - ensure params is an object if provided
    if (ctx.params !== undefined && ctx.params !== null) {
      if (typeof ctx.params !== 'object') {
        throw new ValidationError(
          'Input must be an object',
          [{ path: '', message: 'Expected object, received ' + typeof ctx.params }],
          ctx.tracing?.correlationId
        );
      }
    }

    return next();
  }
}
