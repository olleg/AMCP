/**
 * Stdio entry point for Claude Desktop
 * This runs the MCP server in stdio mode (no HTTP server)
 */

import {
  McpFramework,
  TracingMiddleware,
  AuditMiddleware,
  ErrorHandlerMiddleware,
  MemoryAdapter,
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
  // Use memory adapter for stdio mode (simpler, no Redis needed)
  const storage = new MemoryAdapter();

  // Minimal logging for stdio mode - MUST go to stderr to avoid corrupting MCP protocol
  const logger = new PinoLogger({
    level: 'warn',
    serviceName: 'axinom-docs',
    prettyPrint: false,
    destination: 'stderr',
  });

  // Initialize framework in stdio mode
  const framework = new McpFramework({
    name: 'axinom-docs',
    version: '1.0.0',
    transport: 'stdio', // Use stdio for Claude Desktop
  });

  framework.useLogger(logger);
  framework.useStorage(storage);

  // Minimal middleware for stdio
  framework.use(new ErrorHandlerMiddleware());
  framework.use(new TracingMiddleware());
  framework.use(new AuditMiddleware({ storage }));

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

  // Start in stdio mode
  await framework.start();
}

main().catch((error) => {
  console.error('Failed to start:', error);
  process.exit(1);
});
