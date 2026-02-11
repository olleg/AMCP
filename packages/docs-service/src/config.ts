import type { RedisConfig, LogLevel } from '@axinom/mcp-framework';

export interface Config {
  port: number;
  host: string;
  logLevel: LogLevel;
  apiKeys: string[];
  redis: RedisConfig;
  docsBaseUrl: string;
  scraperUserAgent: string;
  scraperRequestDelayMs: number;
  scraperMaxConcurrent: number;
  scraperTimeoutMs: number;
  maxPagesPerContext: number;
  maxContextTokens: number;
}

function getEnvOrDefault(key: string, defaultValue: string): string {
  return process.env[key] || defaultValue;
}

function getEnvAsNumber(key: string, defaultValue: number): number {
  const value = process.env[key];
  if (!value) return defaultValue;
  const parsed = parseInt(value, 10);
  return isNaN(parsed) ? defaultValue : parsed;
}

function getEnvAsArray(key: string, defaultValue: string[] = []): string[] {
  const value = process.env[key];
  if (!value) return defaultValue;
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

export function loadConfig(): Config {
  return {
    port: getEnvAsNumber('PORT', 3000),
    host: getEnvOrDefault('HOST', '0.0.0.0'),
    logLevel: getEnvOrDefault('LOG_LEVEL', 'info') as LogLevel,
    apiKeys: getEnvAsArray('API_KEYS', ['dev-key']),

    redis: {
      host: getEnvOrDefault('REDIS_HOST', 'localhost'),
      port: getEnvAsNumber('REDIS_PORT', 6379),
      password: process.env.REDIS_PASSWORD || undefined,
      db: getEnvAsNumber('REDIS_DB', 0),
      keyPrefix: getEnvOrDefault('REDIS_KEY_PREFIX', 'docs:'),
    },

    docsBaseUrl: getEnvOrDefault('DOCS_BASE_URL', 'https://docs.axinom.com'),
    scraperUserAgent: getEnvOrDefault('SCRAPER_USER_AGENT', 'AMCP-DocsBot/1.0'),
    scraperRequestDelayMs: getEnvAsNumber('SCRAPER_REQUEST_DELAY_MS', 500),
    scraperMaxConcurrent: getEnvAsNumber('SCRAPER_MAX_CONCURRENT', 3),
    scraperTimeoutMs: getEnvAsNumber('SCRAPER_TIMEOUT_MS', 30000),

    maxPagesPerContext: getEnvAsNumber('MAX_PAGES_PER_CONTEXT', 10),
    maxContextTokens: getEnvAsNumber('MAX_CONTEXT_TOKENS', 50000),
  };
}

export const config = loadConfig();
