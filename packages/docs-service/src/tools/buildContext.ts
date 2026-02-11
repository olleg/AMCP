import { z } from 'zod';
import { ToolBuilder, jsonResponse } from '@axinom/mcp-framework';
import type { DocsIndexer } from '../indexer/DocsIndexer.js';
import type { Config } from '../config.js';

const inputSchema = z.object({
  query: z.string().min(1).describe('Topic or question to build context for'),
  maxPages: z.number().int().min(1).max(20).default(5).describe('Maximum pages to include'),
  maxTokens: z.number().int().min(1000).max(100000).default(50000).describe('Approximate token limit'),
  format: z.enum(['markdown', 'structured']).default('markdown').describe('Output format'),
});

const outputSchema = z.object({
  context: z.string(),
  sources: z.array(z.object({
    pageId: z.string(),
    title: z.string(),
    url: z.string(),
    relevanceScore: z.number(),
  })),
  tokenEstimate: z.number(),
  truncated: z.boolean(),
});

/**
 * Estimate token count (rough approximation: ~4 chars per token)
 */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Build markdown context from pages
 */
function buildMarkdownContext(
  pages: Array<{ title: string; url: string; content: string; relevanceScore: number }>,
  maxTokens: number
): { context: string; truncated: boolean } {
  const lines: string[] = [];
  let totalTokens = 0;
  let truncated = false;

  lines.push('# Documentation Context\n');
  lines.push('The following documentation pages are relevant to your query:\n');

  for (const page of pages) {
    const pageHeader = `\n## ${page.title}\n\nSource: ${page.url}\n\n`;
    const headerTokens = estimateTokens(pageHeader);

    // Check if we can fit the header
    if (totalTokens + headerTokens > maxTokens) {
      truncated = true;
      break;
    }

    lines.push(pageHeader);
    totalTokens += headerTokens;

    // Add content, possibly truncated
    const contentTokens = estimateTokens(page.content);
    const remainingTokens = maxTokens - totalTokens;

    if (contentTokens <= remainingTokens) {
      lines.push(page.content);
      totalTokens += contentTokens;
    } else {
      // Truncate content
      const maxChars = remainingTokens * 4;
      const truncatedContent = page.content.slice(0, maxChars);
      lines.push(truncatedContent + '\n\n[Content truncated...]');
      totalTokens = maxTokens;
      truncated = true;
      break;
    }

    lines.push('\n---\n');
  }

  return {
    context: lines.join(''),
    truncated,
  };
}

/**
 * Build structured context from pages
 */
function buildStructuredContext(
  pages: Array<{ title: string; url: string; content: string; relevanceScore: number }>,
  maxTokens: number
): { context: string; truncated: boolean } {
  const structured = {
    documentationContext: pages.map((page) => ({
      title: page.title,
      url: page.url,
      content: page.content,
      relevance: page.relevanceScore,
    })),
  };

  const context = JSON.stringify(structured, null, 2);
  const tokens = estimateTokens(context);

  if (tokens <= maxTokens) {
    return { context, truncated: false };
  }

  // Truncate by removing content from later pages
  let truncated = false;
  let currentTokens = tokens;

  for (let i = structured.documentationContext.length - 1; i >= 0 && currentTokens > maxTokens; i--) {
    const page = structured.documentationContext[i];
    const contentTokens = estimateTokens(page.content);

    // Truncate this page's content
    const excessTokens = currentTokens - maxTokens;
    const charsToRemove = excessTokens * 4;

    if (charsToRemove >= page.content.length) {
      page.content = '[Content omitted due to token limit]';
      truncated = true;
    } else {
      page.content = page.content.slice(0, -charsToRemove) + '... [truncated]';
      truncated = true;
    }

    currentTokens = estimateTokens(JSON.stringify(structured, null, 2));
  }

  return {
    context: JSON.stringify(structured, null, 2),
    truncated,
  };
}

export function createBuildContextTool(indexer: DocsIndexer, config: Config) {
  return new ToolBuilder('build_context')
    .description(
      'Compile relevant documentation pages into a single context optimized for LLM consumption. ' +
      'Use this when you need comprehensive information about a topic from the documentation.'
    )
    .input(inputSchema)
    .handler(async (input, ctx) => {
      const maxPages = Math.min(input.maxPages ?? 5, config.maxPagesPerContext);
      const maxTokens = Math.min(input.maxTokens ?? 50000, config.maxContextTokens);

      ctx.logger.info('Building context', {
        query: input.query,
        maxPages,
        maxTokens,
        format: input.format,
      });

      // Search for relevant pages
      const searchResults = await indexer.search(input.query, {
        limit: maxPages * 2, // Get more to have options
      });

      if (searchResults.length === 0) {
        return jsonResponse({
          context: 'No relevant documentation found for the given query.',
          sources: [],
          tokenEstimate: 0,
          truncated: false,
        });
      }

      // Take top pages
      const topResults = searchResults.slice(0, maxPages);

      // Build context based on format
      const pages = topResults.map((r) => ({
        title: r.document.title,
        url: r.document.url,
        content: r.document.content,
        relevanceScore: r.relevanceScore,
      }));

      const { context, truncated } =
        input.format === 'markdown'
          ? buildMarkdownContext(pages, maxTokens)
          : buildStructuredContext(pages, maxTokens);

      const response = {
        context,
        sources: topResults.map((r) => ({
          pageId: r.document.id,
          title: r.document.title,
          url: r.document.url,
          relevanceScore: Math.round(r.relevanceScore * 100) / 100,
        })),
        tokenEstimate: estimateTokens(context),
        truncated,
      };

      ctx.logger.info('Context built', {
        sources: response.sources.length,
        tokenEstimate: response.tokenEstimate,
        truncated: response.truncated,
      });

      return jsonResponse(response);
    })
    .build();
}
