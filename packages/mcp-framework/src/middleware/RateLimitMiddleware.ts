import type {
  Middleware,
  RequestContext,
  NextFunction,
  ToolResponse,
  RateLimitConfig,
  StorageAdapter,
} from '../types.js';
import { RateLimitError } from '../errors/RateLimitError.js';
import { MemoryAdapter } from '../storage/MemoryAdapter.js';

interface RateLimitEntry {
  count: number;
  windowStart: number;
}

/**
 * Rate limit middleware - limits requests per API key using sliding window
 */
export class RateLimitMiddleware implements Middleware {
  public readonly name = 'RateLimitMiddleware';
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly storage: StorageAdapter;
  private readonly keyGenerator: (ctx: RequestContext) => string;

  constructor(config: RateLimitConfig) {
    this.windowMs = config.windowMs || 60000; // Default 1 minute
    this.maxRequests = config.maxRequests;
    this.storage = config.storage || new MemoryAdapter();
    this.keyGenerator = config.keyGenerator || this.defaultKeyGenerator;
  }

  private defaultKeyGenerator(ctx: RequestContext): string {
    // Use API key hash if available, otherwise use a default key
    return ctx.auth?.keyHash || 'anonymous';
  }

  private getRateLimitKey(identifier: string): string {
    return `ratelimit:${identifier}`;
  }

  async execute(ctx: RequestContext, next: NextFunction): Promise<ToolResponse> {
    const identifier = this.keyGenerator(ctx);
    const key = this.getRateLimitKey(identifier);
    const now = Date.now();

    // Get current rate limit entry
    let entry = await this.storage.get<RateLimitEntry>(key);

    // Check if we need to reset the window
    if (!entry || now - entry.windowStart >= this.windowMs) {
      entry = {
        count: 0,
        windowStart: now,
      };
    }

    // Check if rate limit exceeded
    if (entry.count >= this.maxRequests) {
      const retryAfterMs = this.windowMs - (now - entry.windowStart);

      ctx.logger.warn('Rate limit exceeded', {
        identifier,
        count: entry.count,
        maxRequests: this.maxRequests,
        retryAfterMs,
      });

      // Set retry-after header
      ctx.responseHeaders['retry-after'] = String(Math.ceil(retryAfterMs / 1000));

      throw new RateLimitError(
        `Rate limit exceeded. Try again in ${Math.ceil(retryAfterMs / 1000)} seconds.`,
        retryAfterMs,
        ctx.tracing?.correlationId
      );
    }

    // Increment count
    entry.count++;

    // Calculate TTL (remaining window time + buffer)
    const ttlSeconds = Math.ceil((this.windowMs - (now - entry.windowStart)) / 1000) + 1;

    // Store updated entry
    await this.storage.set(key, entry, ttlSeconds);

    // Add rate limit headers
    ctx.responseHeaders['x-ratelimit-limit'] = String(this.maxRequests);
    ctx.responseHeaders['x-ratelimit-remaining'] = String(this.maxRequests - entry.count);
    ctx.responseHeaders['x-ratelimit-reset'] = String(
      Math.ceil((entry.windowStart + this.windowMs) / 1000)
    );

    return next();
  }
}
