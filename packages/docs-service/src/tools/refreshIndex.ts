import { z } from 'zod';
import { ToolBuilder, jsonResponse, errorResponse } from '@axinom/mcp-framework';
import type { DocsScraper } from '../scraper/DocsScraper.js';
import type { DocsIndexer } from '../indexer/DocsIndexer.js';

const inputSchema = z.object({
  clearFirst: z.boolean().default(false).describe('Clear existing index before re-indexing'),
});

const outputSchema = z.object({
  success: z.boolean(),
  stats: z.object({
    totalPages: z.number(),
    totalContentSize: z.number(),
    lastFullIndex: z.string(),
    categories: z.record(z.number()),
  }).optional(),
  durationMs: z.number(),
  message: z.string(),
});

// Track if indexing is in progress
let indexingInProgress = false;

export function createRefreshIndexTool(scraper: DocsScraper, indexer: DocsIndexer) {
  return new ToolBuilder('refresh_index')
    .description(
      'Trigger a re-crawl and re-index of the documentation. ' +
      'This is an admin operation that fetches all documentation pages and updates the search index. ' +
      'The operation may take several minutes depending on the size of the documentation.'
    )
    .input(inputSchema)
    .handler(async (input, ctx) => {
      if (indexingInProgress) {
        return errorResponse(
          'Indexing is already in progress. Please wait for it to complete.',
          'INDEXING_IN_PROGRESS'
        );
      }

      indexingInProgress = true;
      const startTime = performance.now();

      try {
        ctx.logger.info('Starting index refresh', { clearFirst: input.clearFirst });

        // Clear index if requested
        if (input.clearFirst) {
          ctx.logger.info('Clearing existing index');
          await indexer.clearIndex();
        }

        // Scrape all documentation
        ctx.logger.info('Starting documentation scrape');
        const pages = await scraper.scrapeAll((progress) => {
          ctx.logger.debug('Scraping progress', { ...progress });
        });

        if (pages.length === 0) {
          const durationMs = Math.round(performance.now() - startTime);
          return jsonResponse({
            success: false,
            durationMs,
            message: 'No pages were found during scraping. Please check the documentation URL.',
          });
        }

        // Index all pages
        ctx.logger.info('Starting indexing', { totalPages: pages.length });
        const stats = await indexer.indexAll(pages);

        const durationMs = Math.round(performance.now() - startTime);

        ctx.logger.info('Index refresh complete', {
          ...stats,
          durationMs,
        });

        return jsonResponse({
          success: true,
          stats,
          durationMs,
          message: `Successfully indexed ${stats.totalPages} pages in ${Math.round(durationMs / 1000)} seconds.`,
        });
      } catch (error) {
        const durationMs = Math.round(performance.now() - startTime);
        const errorMessage = error instanceof Error ? error.message : String(error);

        ctx.logger.error('Index refresh failed', {
          error: errorMessage,
          durationMs,
        });

        return errorResponse(
          `Indexing failed: ${errorMessage}`,
          'INDEXING_FAILED'
        );
      } finally {
        indexingInProgress = false;
      }
    })
    .build();
}
