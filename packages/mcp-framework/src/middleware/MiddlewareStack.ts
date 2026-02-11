import type {
  Middleware,
  MiddlewareFunction,
  RequestContext,
  NextFunction,
  ToolResponse,
} from '../types.js';

/**
 * Middleware stack - composes middleware in order
 */
export class MiddlewareStack {
  private middlewares: Middleware[] = [];

  /**
   * Add middleware to the stack
   */
  use(middleware: Middleware): this {
    this.middlewares.push(middleware);
    return this;
  }

  /**
   * Get list of middleware names (for debugging)
   */
  getMiddlewareNames(): string[] {
    return this.middlewares.map((m) => m.name);
  }

  /**
   * Execute the middleware stack with a final handler
   */
  async execute(
    ctx: RequestContext,
    handler: () => Promise<ToolResponse>
  ): Promise<ToolResponse> {
    // Compose middleware from right to left
    let index = this.middlewares.length;

    const dispatch = async (i: number): Promise<ToolResponse> => {
      if (i <= index) {
        index = i;
      }

      if (i >= this.middlewares.length) {
        // End of middleware chain, call the actual handler
        return handler();
      }

      const middleware = this.middlewares[i];
      const next: NextFunction = () => dispatch(i + 1);

      return middleware.execute(ctx, next);
    };

    return dispatch(0);
  }
}

/**
 * Helper to create a middleware from a function
 */
export function createMiddleware(
  name: string,
  fn: MiddlewareFunction
): Middleware {
  return {
    name,
    execute: fn,
  };
}
