import { createHash } from 'node:crypto';
import type {
  Middleware,
  RequestContext,
  NextFunction,
  ToolResponse,
  AuthConfig,
} from '../types.js';
import { AuthError } from '../errors/AuthError.js';

/**
 * Authentication middleware - validates API keys
 */
export class AuthMiddleware implements Middleware {
  public readonly name = 'AuthMiddleware';
  private readonly keys: Set<string>;
  private readonly header: string;
  private readonly enabled: boolean;

  constructor(config: AuthConfig) {
    this.keys = new Set(config.keys);
    this.header = (config.header || 'x-api-key').toLowerCase();
    this.enabled = config.enabled !== false;
  }

  /**
   * Hash an API key for safe logging
   */
  private hashKey(key: string): string {
    return createHash('sha256').update(key).digest('hex').slice(0, 8);
  }

  /**
   * Generate a short key identifier (first 4 chars + last 4 chars)
   */
  private getKeyId(key: string): string {
    if (key.length <= 8) {
      return this.hashKey(key);
    }
    return `${key.slice(0, 4)}...${key.slice(-4)}`;
  }

  async execute(ctx: RequestContext, next: NextFunction): Promise<ToolResponse> {
    // If auth is disabled, mark as authenticated and continue
    if (!this.enabled) {
      ctx.auth = { authenticated: true };
      return next();
    }

    const apiKey = ctx.headers[this.header];

    // Check if key is provided
    if (!apiKey) {
      ctx.logger.warn('Authentication failed: missing API key', {
        header: this.header,
        tool: ctx.toolName,
      });
      throw new AuthError(
        'Missing API key',
        { header: this.header },
        ctx.tracing?.correlationId
      );
    }

    // Check if key is valid
    if (!this.keys.has(apiKey)) {
      ctx.logger.warn('Authentication failed: invalid API key', {
        keyId: this.getKeyId(apiKey),
        tool: ctx.toolName,
      });
      throw new AuthError(
        'Invalid API key',
        undefined,
        ctx.tracing?.correlationId
      );
    }

    // Set auth context
    ctx.auth = {
      authenticated: true,
      keyId: this.getKeyId(apiKey),
      keyHash: this.hashKey(apiKey),
    };

    // Update logger with auth context
    ctx.logger = ctx.logger.child({
      keyId: ctx.auth.keyId,
    });

    ctx.logger.debug('Authentication successful');

    return next();
  }
}
