import type { Logger } from '@axinom/mcp-framework';

export interface LlmsEntry {
  title: string;
  path: string;
}

/**
 * Parser for /llms.txt endpoint
 * This endpoint exposes raw markdown file paths from Docusaurus sites
 */
export class LlmsTxtParser {
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger.child({ component: 'LlmsTxtParser' });
  }

  /**
   * Fetch and parse /llms.txt from a base URL
   */
  async fetch(baseUrl: string): Promise<LlmsEntry[]> {
    const llmsTxtUrl = new URL('/llms.txt', baseUrl).toString();
    this.logger.info('Fetching llms.txt', { url: llmsTxtUrl });

    try {
      const response = await fetch(llmsTxtUrl, {
        headers: {
          'User-Agent': 'AMCP-DocsBot/1.0',
          Accept: 'text/plain, text/markdown',
        },
      });

      if (!response.ok) {
        this.logger.warn('llms.txt fetch failed', {
          url: llmsTxtUrl,
          status: response.status,
        });
        return [];
      }

      const text = await response.text();
      return this.parse(text);
    } catch (error) {
      this.logger.error('llms.txt fetch error', {
        url: llmsTxtUrl,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  }

  /**
   * Parse llms.txt content
   * Format: markdown with links like - [Title](/path/to/file.md)
   */
  parse(content: string): LlmsEntry[] {
    const entries: LlmsEntry[] = [];

    // Match markdown links: [Title](/path/to/file.md)
    const linkRegex = /\[([^\]]+)\]\(([^)]+\.md)\)/g;
    let match;

    while ((match = linkRegex.exec(content)) !== null) {
      const title = match[1].trim();
      const path = match[2].trim();

      if (title && path) {
        entries.push({ title, path });
      }
    }

    this.logger.info('llms.txt parsed', { entryCount: entries.length });
    return entries;
  }

  /**
   * Convert a relative path to a full URL for fetching markdown
   */
  toMarkdownUrl(baseUrl: string, path: string): string {
    // Remove leading slash if present
    const cleanPath = path.startsWith('/') ? path.slice(1) : path;
    return new URL(cleanPath, baseUrl).toString();
  }
}
