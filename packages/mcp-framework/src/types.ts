import type { z } from 'zod';

/**
 * Logger interface - abstraction for logging implementations
 */
export interface Logger {
  trace(msg: string, data?: Record<string, unknown>): void;
  debug(msg: string, data?: Record<string, unknown>): void;
  info(msg: string, data?: Record<string, unknown>): void;
  warn(msg: string, data?: Record<string, unknown>): void;
  error(msg: string, data?: Record<string, unknown>): void;
  fatal(msg: string, data?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

/**
 * Storage adapter interface - abstraction for storage implementations
 */
export interface StorageAdapter {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  delete(key: string): Promise<boolean>;
  exists(key: string): Promise<boolean>;
  keys(pattern: string): Promise<string[]>;

  // Batch operations
  mget<T>(keys: string[]): Promise<(T | null)[]>;
  mset<T>(entries: Record<string, T>, ttlSeconds?: number): Promise<void>;

  // List operations (for audit logs)
  lpush(key: string, ...values: string[]): Promise<number>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
  ltrim(key: string, start: number, stop: number): Promise<void>;

  // Health check
  ping(): Promise<boolean>;

  // Cleanup
  close(): Promise<void>;
}

/**
 * Authentication context populated by auth middleware
 */
export interface AuthContext {
  authenticated: boolean;
  keyId?: string;
  keyHash?: string;
}

/**
 * Tracing context populated by tracing middleware
 */
export interface TracingContext {
  correlationId: string;
  requestId: string;
  startTime: number;
  duration?: number;
}

/**
 * Request context passed through middleware chain
 */
export interface RequestContext {
  // Core request info
  method: string;
  toolName: string;
  params: unknown;
  headers: Record<string, string | undefined>;

  // Populated by middleware
  auth?: AuthContext;
  tracing?: TracingContext;
  logger: Logger;

  // Storage reference
  storage?: StorageAdapter;

  // Response metadata
  responseHeaders: Record<string, string>;
}

/**
 * Tool response format
 */
export interface ToolResponse<T = unknown> {
  content: Array<{
    type: 'text' | 'resource';
    text?: string;
    resource?: {
      uri: string;
      text?: string;
      mimeType?: string;
    };
  }>;
  structuredContent?: T;
  isError?: boolean;
}

/**
 * Tool handler function type
 */
export type ToolHandler<TInput = unknown, TOutput = unknown> = (
  input: TInput,
  ctx: RequestContext
) => Promise<ToolResponse<TOutput>>;

/**
 * Tool definition with schema and handler
 */
export interface ToolDefinition<TInput = unknown, TOutput = unknown> {
  name: string;
  description: string;
  inputSchema: z.ZodType<TInput>;
  outputSchema?: z.ZodType<TOutput>;
  handler: ToolHandler<TInput, TOutput>;
}

/**
 * Middleware next function
 */
export type NextFunction = () => Promise<ToolResponse>;

/**
 * Middleware function type
 */
export type MiddlewareFunction = (
  ctx: RequestContext,
  next: NextFunction
) => Promise<ToolResponse>;

/**
 * Middleware interface for class-based middleware
 */
export interface Middleware {
  name: string;
  execute: MiddlewareFunction;
}

/**
 * Framework configuration
 */
export interface FrameworkConfig {
  name: string;
  version: string;
  transport: 'http' | 'stdio';
  port?: number;
  host?: string;
}

/**
 * Health check result for individual component
 */
export interface ComponentHealth {
  status: 'healthy' | 'unhealthy';
  latencyMs?: number;
  error?: string;
  details?: Record<string, unknown>;
}

/**
 * Aggregated health status
 */
export interface HealthStatus {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  uptime: number;
  version: string;
  checks: Record<string, ComponentHealth>;
}

/**
 * Health checker interface
 */
export interface HealthChecker {
  name: string;
  check(): Promise<ComponentHealth>;
}

/**
 * Log levels
 */
export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';

/**
 * Logger configuration
 */
export interface LoggerConfig {
  level: LogLevel;
  serviceName?: string;
  prettyPrint?: boolean;
  /** Output destination: 'stdout' (default) or 'stderr' (required for stdio transport) */
  destination?: 'stdout' | 'stderr';
}

/**
 * Redis configuration
 */
export interface RedisConfig {
  host: string;
  port: number;
  password?: string;
  db?: number;
  keyPrefix?: string;
  maxRetries?: number;
  retryDelayMs?: number;
  connectTimeout?: number;
}

/**
 * Auth middleware configuration
 */
export interface AuthConfig {
  keys: string[];
  header?: string;
  enabled?: boolean;
}

/**
 * Tracing middleware configuration
 */
export interface TracingConfig {
  headerName?: string;
}

/**
 * Audit middleware configuration
 */
export interface AuditConfig {
  logSuccess?: boolean;
  logFailure?: boolean;
  storage?: StorageAdapter;
  redactFields?: string[];
  maxEntries?: number;
}

/**
 * Rate limit middleware configuration
 */
export interface RateLimitConfig {
  windowMs?: number;
  maxRequests: number;
  storage?: StorageAdapter;
  keyGenerator?: (ctx: RequestContext) => string;
}

/**
 * Audit log entry
 */
export interface AuditEntry {
  timestamp: string;
  correlationId?: string;
  requestId?: string;
  keyId?: string;
  tool: string;
  input: unknown;
  success: boolean;
  durationMs?: number;
  error?: string;
}
