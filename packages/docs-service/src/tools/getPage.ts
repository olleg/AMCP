import { z } from 'zod';
import { ToolBuilder, jsonResponse, errorResponse } from '@axinom/mcp-framework';
import type { DocsIndexer } from '../indexer/DocsIndexer.js';

const inputSchema = z.object({
  pageId: z.string().optional().describe('Page identifier from search results'),
  url: z.string().url().optional().describe('Direct URL to the page'),
  includeMetadata: z.boolean().default(true).describe('Include page metadata'),
}).refine(
  (data) => data.pageId || data.url,
  { message: 'Either pageId or url must be provided' }
);

const outputSchema = z.object({
  page: z.object({
    id: z.string(),
    title: z.string(),
    url: z.string(),
    content: z.string(),
    category: z.string().optional(),
    description: z.string().optional(),
    breadcrumbs: z.array(z.string()).optional(),
    lastModified: z.string().optional(),
  }),
});

export function createGetPageTool(indexer: DocsIndexer) {
  return new ToolBuilder('get_page')
    .description(
      'Retrieve full content of a specific documentation page by ID or URL.'
    )
    .input(inputSchema)
    .handler(async (input, ctx) => {
      const identifier = input.pageId || input.url!;

      ctx.logger.info('Getting page', { identifier });

      const page = await indexer.getPage(identifier);

      if (!page) {
        ctx.logger.warn('Page not found', { identifier });
        return errorResponse(`Page not found: ${identifier}`, 'NOT_FOUND');
      }

      const response = {
        page: {
          id: page.id,
          title: page.title,
          url: page.url,
          content: page.content,
          ...(input.includeMetadata && {
            category: page.category,
            description: page.description,
            breadcrumbs: page.breadcrumbs,
            lastModified: page.lastModified,
          }),
        },
      };

      ctx.logger.info('Page retrieved', {
        pageId: page.id,
        contentLength: page.content.length,
      });

      return jsonResponse(response);
    })
    .build();
}
