import pino from 'pino';
import type { Logger, LoggerConfig, LogLevel } from '../types.js';

/**
 * Pino-based logger implementation
 */
export class PinoLogger implements Logger {
  private readonly logger: pino.Logger;

  constructor(config: LoggerConfig) {
    // For stdio mode, we MUST write to stderr to avoid corrupting the MCP protocol
    const destination = config.destination === 'stderr'
      ? pino.destination(2)  // fd 2 = stderr
      : undefined;

    const transport =
      config.prettyPrint && !destination
        ? pino.transport({
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:standard',
              ignore: 'pid,hostname',
            },
          })
        : undefined;

    this.logger = pino(
      {
        level: config.level,
        base: config.serviceName ? { service: config.serviceName } : undefined,
        timestamp: pino.stdTimeFunctions.isoTime,
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers["x-api-key"]',
            'input.password',
            'input.secret',
            'input.token',
          ],
          censor: '[REDACTED]',
        },
        serializers: {
          err: pino.stdSerializers.err,
        },
      },
      destination || transport
    );
  }

  trace(msg: string, data?: Record<string, unknown>): void {
    if (data) {
      this.logger.trace(data, msg);
    } else {
      this.logger.trace(msg);
    }
  }

  debug(msg: string, data?: Record<string, unknown>): void {
    if (data) {
      this.logger.debug(data, msg);
    } else {
      this.logger.debug(msg);
    }
  }

  info(msg: string, data?: Record<string, unknown>): void {
    if (data) {
      this.logger.info(data, msg);
    } else {
      this.logger.info(msg);
    }
  }

  warn(msg: string, data?: Record<string, unknown>): void {
    if (data) {
      this.logger.warn(data, msg);
    } else {
      this.logger.warn(msg);
    }
  }

  error(msg: string, data?: Record<string, unknown>): void {
    if (data) {
      this.logger.error(data, msg);
    } else {
      this.logger.error(msg);
    }
  }

  fatal(msg: string, data?: Record<string, unknown>): void {
    if (data) {
      this.logger.fatal(data, msg);
    } else {
      this.logger.fatal(msg);
    }
  }

  child(bindings: Record<string, unknown>): Logger {
    const childLogger = new PinoLogger({ level: 'trace' as LogLevel });
    // @ts-expect-error - accessing private field for child logger
    childLogger.logger = this.logger.child(bindings);
    return childLogger;
  }
}

/**
 * Create a console logger (for simple use cases)
 */
export class ConsoleLogger implements Logger {
  private readonly bindings: Record<string, unknown>;

  constructor(bindings: Record<string, unknown> = {}) {
    this.bindings = bindings;
  }

  private formatMessage(
    level: string,
    msg: string,
    data?: Record<string, unknown>
  ): string {
    const timestamp = new Date().toISOString();
    const extra = { ...this.bindings, ...data };
    const extraStr = Object.keys(extra).length > 0 ? ` ${JSON.stringify(extra)}` : '';
    return `[${timestamp}] ${level.toUpperCase()}: ${msg}${extraStr}`;
  }

  trace(msg: string, data?: Record<string, unknown>): void {
    console.debug(this.formatMessage('trace', msg, data));
  }

  debug(msg: string, data?: Record<string, unknown>): void {
    console.debug(this.formatMessage('debug', msg, data));
  }

  info(msg: string, data?: Record<string, unknown>): void {
    console.info(this.formatMessage('info', msg, data));
  }

  warn(msg: string, data?: Record<string, unknown>): void {
    console.warn(this.formatMessage('warn', msg, data));
  }

  error(msg: string, data?: Record<string, unknown>): void {
    console.error(this.formatMessage('error', msg, data));
  }

  fatal(msg: string, data?: Record<string, unknown>): void {
    console.error(this.formatMessage('fatal', msg, data));
  }

  child(bindings: Record<string, unknown>): Logger {
    return new ConsoleLogger({ ...this.bindings, ...bindings });
  }
}
