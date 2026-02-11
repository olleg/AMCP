import { z } from 'zod';
import { ToolBuilder, jsonResponse } from '@axinom/mcp-framework';
import type { DocsIndexer } from '../indexer/DocsIndexer.js';

const inputSchema = z.object({
  query: z.string().min(1).max(500).describe('Search query'),
  limit: z.number().int().min(1).max(50).default(10).describe('Maximum results to return'),
  category: z.string().optional().describe('Filter by category/section'),
});

const outputSchema = z.object({
  results: z.array(z.object({
    pageId: z.string(),
    title: z.string(),
    url: z.string(),
    excerpt: z.string(),
    relevanceScore: z.number(),
    category: z.string().optional(),
  })),
  totalMatches: z.number(),
  searchDurationMs: z.number(),
});

export function createSearchDocsTool(indexer: DocsIndexer) {
  return new ToolBuilder('search_docs')
    .description(
      'Search Axinom documentation by query string. Returns matching pages with relevance scores and excerpts.'
    )
    .input(inputSchema)
    .output(outputSchema)
    .handler(async (input, ctx) => {
      const startTime = performance.now();

      ctx.logger.info('Searching docs', {
        query: input.query,
        limit: input.limit,
        category: input.category,
      });

      const results = await indexer.search(input.query, {
        limit: input.limit,
        category: input.category,
      });

      const durationMs = Math.round(performance.now() - startTime);

      const response = {
        results: results.map((r) => ({
          pageId: r.document.id,
          title: r.document.title,
          url: r.document.url,
          excerpt: r.excerpt,
          relevanceScore: Math.round(r.relevanceScore * 100) / 100,
          category: r.document.category,
        })),
        totalMatches: results.length,
        searchDurationMs: durationMs,
      };

      ctx.logger.info('Search completed', {
        totalMatches: response.totalMatches,
        durationMs,
      });

      return jsonResponse(response);
    })
    .build();
}
