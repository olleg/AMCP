import {
  McpFramework,
  AuthMiddleware,
  TracingMiddleware,
  AuditMiddleware,
  RateLimitMiddleware,
  ErrorHandlerMiddleware,
  RedisAdapter,
  PinoLogger,
} from '@axinom/mcp-framework';

import { createSearchDocsTool } from './tools/searchDocs.js';
import { createGetPageTool } from './tools/getPage.js';
import { createBuildContextTool } from './tools/buildContext.js';
import { createRefreshIndexTool } from './tools/refreshIndex.js';
import { DocsIndexer } from './indexer/DocsIndexer.js';
import { DocsScraper } from './scraper/DocsScraper.js';
import { config } from './config.js';

async function main() {
  // Initialize logger
  const logger = new PinoLogger({
    level: config.logLevel,
    serviceName: 'axinom-docs',
    prettyPrint: process.env.NODE_ENV !== 'production',
  });

  logger.info('Starting Axinom Docs MCP Service', {
    port: config.port,
    docsBaseUrl: config.docsBaseUrl,
  });

  // Initialize framework
  const framework = new McpFramework({
    name: 'axinom-docs',
    version: '1.0.0',
    transport: 'http',
    port: config.port,
    host: config.host,
  });

  framework.useLogger(logger);

  // Initialize storage
  const storage = new RedisAdapter(config.redis, logger);
  framework.useStorage(storage);

  // Add middleware stack (order matters!)
  framework.use(new ErrorHandlerMiddleware());   // Catch all errors
  framework.use(new TracingMiddleware());        // Add correlation IDs
  framework.use(new AuthMiddleware({             // Validate API keys
    keys: config.apiKeys,
    header: 'x-api-key',
  }));
  framework.use(new RateLimitMiddleware({        // Rate limiting
    maxRequests: 100,
    windowMs: 60000,
    storage,
  }));
  framework.use(new AuditMiddleware({            // Audit logging
    storage,
    logSuccess: true,
    logFailure: true,
  }));

  // Initialize service components
  const scraper = new DocsScraper(
    {
      baseUrl: config.docsBaseUrl,
      userAgent: config.scraperUserAgent,
      requestDelayMs: config.scraperRequestDelayMs,
      maxConcurrent: config.scraperMaxConcurrent,
      timeoutMs: config.scraperTimeoutMs,
    },
    logger
  );

  const indexer = new DocsIndexer(storage, logger);

  // Register MCP tools
  framework.registerTool(createSearchDocsTool(indexer));
  framework.registerTool(createGetPageTool(indexer));
  framework.registerTool(createBuildContextTool(indexer, config));
  framework.registerTool(createRefreshIndexTool(scraper, indexer));

  // Handle graceful shutdown
  const shutdown = async () => {
    logger.info('Shutting down...');
    await framework.stop();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  // Start server
  await framework.start();

  logger.info('Axinom Docs MCP Service is running', {
    healthEndpoint: `http://${config.host}:${config.port}/health`,
    mcpEndpoint: `http://${config.host}:${config.port}/mcp`,
  });
}

main().catch((error) => {
  console.error('Failed to start service:', error);
  process.exit(1);
});
