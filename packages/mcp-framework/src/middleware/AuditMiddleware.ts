import type {
  Middleware,
  RequestContext,
  NextFunction,
  ToolResponse,
  AuditConfig,
  AuditEntry,
  StorageAdapter,
} from '../types.js';

const AUDIT_LOG_KEY = 'audit:log';
const DEFAULT_MAX_ENTRIES = 10000;

/**
 * Audit middleware - logs all tool invocations
 */
export class AuditMiddleware implements Middleware {
  public readonly name = 'AuditMiddleware';
  private readonly logSuccess: boolean;
  private readonly logFailure: boolean;
  private readonly storage?: StorageAdapter;
  private readonly redactFields: Set<string>;
  private readonly maxEntries: number;

  constructor(config: AuditConfig = {}) {
    this.logSuccess = config.logSuccess !== false;
    this.logFailure = config.logFailure !== false;
    this.storage = config.storage;
    this.redactFields = new Set(config.redactFields || ['password', 'secret', 'token', 'key']);
    this.maxEntries = config.maxEntries || DEFAULT_MAX_ENTRIES;
  }

  /**
   * Redact sensitive fields from input
   */
  private redactInput(input: unknown): unknown {
    if (input === null || input === undefined) {
      return input;
    }

    if (typeof input !== 'object') {
      return input;
    }

    if (Array.isArray(input)) {
      return input.map((item) => this.redactInput(item));
    }

    const redacted: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (this.redactFields.has(key.toLowerCase())) {
        redacted[key] = '[REDACTED]';
      } else if (typeof value === 'object' && value !== null) {
        redacted[key] = this.redactInput(value);
      } else {
        redacted[key] = value;
      }
    }
    return redacted;
  }

  /**
   * Create audit entry
   */
  private createAuditEntry(
    ctx: RequestContext,
    success: boolean,
    error?: string
  ): AuditEntry {
    return {
      timestamp: new Date().toISOString(),
      correlationId: ctx.tracing?.correlationId,
      requestId: ctx.tracing?.requestId,
      keyId: ctx.auth?.keyId,
      tool: ctx.toolName,
      input: this.redactInput(ctx.params),
      success,
      durationMs: ctx.tracing?.duration,
      error,
    };
  }

  /**
   * Persist audit entry to storage
   */
  private async persistAuditEntry(entry: AuditEntry): Promise<void> {
    if (!this.storage) return;

    try {
      // Add entry to list
      await this.storage.lpush(AUDIT_LOG_KEY, JSON.stringify(entry));

      // Trim list to max entries
      await this.storage.ltrim(AUDIT_LOG_KEY, 0, this.maxEntries - 1);
    } catch (err) {
      // Don't fail the request if audit logging fails
      console.error('Failed to persist audit entry:', err);
    }
  }

  async execute(ctx: RequestContext, next: NextFunction): Promise<ToolResponse> {
    try {
      const result = await next();

      if (this.logSuccess) {
        const entry = this.createAuditEntry(ctx, true);

        ctx.logger.info('Audit: tool invocation succeeded', {
          audit: entry,
        });

        await this.persistAuditEntry(entry);
      }

      return result;
    } catch (error) {
      if (this.logFailure) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const entry = this.createAuditEntry(ctx, false, errorMessage);

        ctx.logger.warn('Audit: tool invocation failed', {
          audit: entry,
        });

        await this.persistAuditEntry(entry);
      }

      throw error;
    }
  }

  /**
   * Get recent audit entries (requires storage)
   */
  async getAuditLog(limit: number = 100): Promise<AuditEntry[]> {
    if (!this.storage) {
      return [];
    }

    const entries = await this.storage.lrange(AUDIT_LOG_KEY, 0, limit - 1);
    return entries.map((entry) => JSON.parse(entry) as AuditEntry);
  }
}
