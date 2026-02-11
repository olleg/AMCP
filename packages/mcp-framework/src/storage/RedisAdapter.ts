import { Redis } from 'ioredis';
import type { StorageAdapter, RedisConfig, Logger } from '../types.js';

/**
 * Redis-based storage adapter
 */
export class RedisAdapter implements StorageAdapter {
  private client: Redis;
  private readonly keyPrefix: string;
  private readonly logger?: Logger;

  constructor(config: RedisConfig, logger?: Logger) {
    this.keyPrefix = config.keyPrefix || '';
    this.logger = logger;

    this.client = new Redis({
      host: config.host,
      port: config.port,
      password: config.password,
      db: config.db || 0,
      retryStrategy: (times: number) => {
        const maxRetries = config.maxRetries || 10;
        if (times > maxRetries) {
          this.logger?.error('Redis max retries exceeded', { times, maxRetries });
          return null; // Stop retrying
        }
        const delay = Math.min(times * (config.retryDelayMs || 100), 3000);
        this.logger?.warn('Redis connection retry', { attempt: times, delayMs: delay });
        return delay;
      },
      connectTimeout: config.connectTimeout || 10000,
      lazyConnect: true,
    });

    this.client.on('error', (err: Error) => {
      this.logger?.error('Redis client error', { error: err.message });
    });

    this.client.on('connect', () => {
      this.logger?.info('Redis connected');
    });

    this.client.on('ready', () => {
      this.logger?.info('Redis ready');
    });
  }

  private prefixKey(key: string): string {
    return this.keyPrefix ? `${this.keyPrefix}${key}` : key;
  }

  async get<T>(key: string): Promise<T | null> {
    const data = await this.client.get(this.prefixKey(key));
    if (data === null) return null;
    try {
      return JSON.parse(data) as T;
    } catch {
      return data as unknown as T;
    }
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (ttlSeconds) {
      await this.client.setex(this.prefixKey(key), ttlSeconds, serialized);
    } else {
      await this.client.set(this.prefixKey(key), serialized);
    }
  }

  async delete(key: string): Promise<boolean> {
    const result = await this.client.del(this.prefixKey(key));
    return result > 0;
  }

  async exists(key: string): Promise<boolean> {
    const result = await this.client.exists(this.prefixKey(key));
    return result > 0;
  }

  async keys(pattern: string): Promise<string[]> {
    const keys = await this.client.keys(this.prefixKey(pattern));
    // Remove prefix from returned keys
    if (this.keyPrefix) {
      return keys.map((k: string) => k.slice(this.keyPrefix.length));
    }
    return keys;
  }

  async mget<T>(keys: string[]): Promise<(T | null)[]> {
    if (keys.length === 0) return [];
    const prefixedKeys = keys.map((k: string) => this.prefixKey(k));
    const results = await this.client.mget(prefixedKeys);
    return results.map((data: string | null) => {
      if (data === null) return null;
      try {
        return JSON.parse(data) as T;
      } catch {
        return data as unknown as T;
      }
    });
  }

  async mset<T>(entries: Record<string, T>, ttlSeconds?: number): Promise<void> {
    const pipeline = this.client.pipeline();
    for (const [key, value] of Object.entries(entries)) {
      const serialized = typeof value === 'string' ? value : JSON.stringify(value);
      const prefixedKey = this.prefixKey(key);
      if (ttlSeconds) {
        pipeline.setex(prefixedKey, ttlSeconds, serialized);
      } else {
        pipeline.set(prefixedKey, serialized);
      }
    }
    await pipeline.exec();
  }

  async lpush(key: string, ...values: string[]): Promise<number> {
    return await this.client.lpush(this.prefixKey(key), ...values);
  }

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    return await this.client.lrange(this.prefixKey(key), start, stop);
  }

  async ltrim(key: string, start: number, stop: number): Promise<void> {
    await this.client.ltrim(this.prefixKey(key), start, stop);
  }

  async ping(): Promise<boolean> {
    try {
      const result = await this.client.ping();
      return result === 'PONG';
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.client.quit();
  }

  /**
   * Connect to Redis (call this before using if lazyConnect is true)
   */
  async connect(): Promise<void> {
    await this.client.connect();
  }
}
