import type { Logger } from '@axinom/mcp-framework';
import { HtmlParser } from './HtmlParser.js';
import { SitemapParser } from './SitemapParser.js';
import { LlmsTxtParser, type LlmsEntry } from './LlmsTxtParser.js';
import type { ScrapedPage, ScraperConfig, ScrapingProgress } from './types.js';

/**
 * Documentation scraper - fetches and parses documentation pages
 * Supports:
 * 1. /llms.txt endpoint for raw markdown (preferred for Docusaurus sites)
 * 2. Sitemap-based discovery
 * 3. Crawling as fallback
 */
export class DocsScraper {
  private config: ScraperConfig;
  private parser: HtmlParser;
  private sitemapParser: SitemapParser;
  private llmsTxtParser: LlmsTxtParser;
  private logger: Logger;
  private visitedUrls: Set<string> = new Set();

  constructor(config: ScraperConfig, logger: Logger) {
    this.config = config;
    this.parser = new HtmlParser(config.baseUrl);
    this.sitemapParser = new SitemapParser(logger);
    this.llmsTxtParser = new LlmsTxtParser(logger);
    this.logger = logger.child({ component: 'DocsScraper' });
  }

  /**
   * Fetch raw markdown content from a URL
   */
  async fetchMarkdown(url: string): Promise<string | null> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

      const response = await fetch(url, {
        headers: {
          'User-Agent': this.config.userAgent,
          Accept: 'text/markdown, text/plain, */*',
        },
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) {
        this.logger.warn('Failed to fetch markdown', {
          url,
          status: response.status,
        });
        return null;
      }

      return await response.text();
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        this.logger.warn('Request timeout', { url });
      } else {
        this.logger.error('Fetch error', {
          url,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return null;
    }
  }

  /**
   * Fetch a single HTML page
   */
  async fetchPage(url: string): Promise<string | null> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);

      const response = await fetch(url, {
        headers: {
          'User-Agent': this.config.userAgent,
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) {
        this.logger.warn('Failed to fetch page', {
          url,
          status: response.status,
        });
        return null;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('text/html')) {
        this.logger.debug('Skipping non-HTML content', { url, contentType });
        return null;
      }

      return await response.text();
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        this.logger.warn('Request timeout', { url });
      } else {
        this.logger.error('Fetch error', {
          url,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return null;
    }
  }

  /**
   * Parse markdown content into a ScrapedPage
   */
  parseMarkdown(markdown: string, url: string, title: string): ScrapedPage {
    // Extract title from first H1 if not provided
    let pageTitle = title;
    const h1Match = markdown.match(/^#\s+(.+)$/m);
    if (h1Match) {
      pageTitle = h1Match[1].trim();
    }

    // Extract description from first paragraph
    let description: string | undefined;
    const lines = markdown.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      // Skip empty lines, headers, and code blocks
      if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('```') && !trimmed.startsWith('-')) {
        description = trimmed.slice(0, 200);
        break;
      }
    }

    // Extract category from URL path
    const urlPath = new URL(url).pathname;
    const pathParts = urlPath.split('/').filter(Boolean);
    const category = pathParts.length > 1 ? pathParts[0] : undefined;

    // Extract links from markdown
    const links: string[] = [];
    const linkRegex = /\[([^\]]+)\]\(([^)]+)\)/g;
    let match;
    while ((match = linkRegex.exec(markdown)) !== null) {
      const href = match[2];
      // Only include internal links
      if (href.startsWith('/') || href.startsWith('./') || href.startsWith('../')) {
        try {
          const absoluteUrl = new URL(href, this.config.baseUrl).toString();
          links.push(absoluteUrl);
        } catch {
          // Invalid URL, skip
        }
      }
    }

    return {
      url,
      title: pageTitle,
      content: markdown,
      links,
      metadata: {
        description,
        category,
      },
    };
  }

  /**
   * Scrape a single HTML page
   */
  async scrapePage(url: string): Promise<ScrapedPage | null> {
    const html = await this.fetchPage(url);
    if (!html) return null;

    try {
      const parsed = this.parser.parse(html, url);

      return {
        url,
        title: parsed.title,
        content: parsed.content,
        links: parsed.links,
        metadata: parsed.metadata,
      };
    } catch (error) {
      this.logger.error('Parse error', {
        url,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Scrape a markdown file directly
   */
  async scrapeMarkdownFile(entry: LlmsEntry): Promise<ScrapedPage | null> {
    const url = this.llmsTxtParser.toMarkdownUrl(this.config.baseUrl, entry.path);

    const markdown = await this.fetchMarkdown(url);
    if (!markdown) return null;

    try {
      return this.parseMarkdown(markdown, url, entry.title);
    } catch (error) {
      this.logger.error('Markdown parse error', {
        url,
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }

  /**
   * Discover all pages - tries /llms.txt first, then sitemap, then crawling
   */
  async discoverPages(
    onProgress?: (progress: ScrapingProgress) => void
  ): Promise<string[]> {
    this.logger.info('Starting page discovery', { baseUrl: this.config.baseUrl });

    // Try /llms.txt first (works for Docusaurus with llms-txt plugin)
    const llmsEntries = await this.llmsTxtParser.fetch(this.config.baseUrl);
    if (llmsEntries.length > 0) {
      this.logger.info('llms.txt discovery complete', { urlCount: llmsEntries.length });
      return llmsEntries.map(e => this.llmsTxtParser.toMarkdownUrl(this.config.baseUrl, e.path));
    }

    // Try sitemap next (works for Docusaurus, Next.js, etc.)
    const sitemapUrl = await this.sitemapParser.discoverSitemap(this.config.baseUrl);
    if (sitemapUrl) {
      const urls = await this.sitemapParser.parse(sitemapUrl);
      if (urls.length > 0) {
        // Filter to only include doc pages from the same domain
        const docUrls = urls.filter(url => {
          try {
            const baseHost = new URL(this.config.baseUrl).hostname;
            const urlHost = new URL(url).hostname;
            return urlHost === baseHost;
          } catch {
            return false;
          }
        });

        this.logger.info('Sitemap discovery complete', {
          totalUrls: urls.length,
          filteredUrls: docUrls.length,
        });

        return docUrls;
      }
    }

    // Fallback to crawling if no sitemap
    this.logger.info('No sitemap found, falling back to crawling');
    return this.discoverPagesByCrawling(onProgress);
  }

  /**
   * Discover pages by crawling links (fallback method)
   */
  private async discoverPagesByCrawling(
    onProgress?: (progress: ScrapingProgress) => void
  ): Promise<string[]> {
    const discovered: Set<string> = new Set();
    const queue: string[] = [this.config.baseUrl];
    const errors: string[] = [];

    while (queue.length > 0) {
      // Take up to maxConcurrent URLs from queue
      const batch = queue.splice(0, this.config.maxConcurrent);

      // Report progress
      onProgress?.({
        phase: 'discovering',
        completed: discovered.size,
        total: discovered.size + queue.length,
        errors: errors.length,
        startedAt: new Date().toISOString(),
        currentUrl: batch[0],
      });

      // Fetch batch in parallel
      const results = await Promise.all(
        batch.map(async (url) => {
          if (discovered.has(url)) return null;
          discovered.add(url);

          await this.delay(this.config.requestDelayMs);
          const page = await this.scrapePage(url);

          return page;
        })
      );

      // Add new links to queue
      for (const page of results) {
        if (page) {
          for (const link of page.links) {
            if (!discovered.has(link) && !queue.includes(link)) {
              queue.push(link);
            }
          }
        }
      }
    }

    this.logger.info('Crawl discovery complete', {
      totalPages: discovered.size,
      errors: errors.length,
    });

    return Array.from(discovered);
  }

  /**
   * Scrape all discovered pages
   * Prefers /llms.txt for raw markdown when available
   */
  async scrapeAll(
    onProgress?: (progress: ScrapingProgress) => void
  ): Promise<ScrapedPage[]> {
    const startedAt = new Date().toISOString();
    const errors: string[] = [];

    // First check if /llms.txt is available
    onProgress?.({
      phase: 'discovering',
      completed: 0,
      total: 0,
      errors: 0,
      startedAt,
    });

    const llmsEntries = await this.llmsTxtParser.fetch(this.config.baseUrl);

    if (llmsEntries.length > 0) {
      // Use raw markdown files
      return this.scrapeAllMarkdown(llmsEntries, onProgress, startedAt);
    }

    // Fall back to HTML scraping
    return this.scrapeAllHtml(onProgress, startedAt);
  }

  /**
   * Scrape all markdown files from /llms.txt entries
   */
  private async scrapeAllMarkdown(
    entries: LlmsEntry[],
    onProgress?: (progress: ScrapingProgress) => void,
    startedAt?: string
  ): Promise<ScrapedPage[]> {
    const start = startedAt || new Date().toISOString();
    const errors: string[] = [];
    const pages: ScrapedPage[] = [];
    let completed = 0;

    this.logger.info('Starting markdown scrape', { totalEntries: entries.length });

    // Scrape in batches
    for (let i = 0; i < entries.length; i += this.config.maxConcurrent) {
      const batch = entries.slice(i, i + this.config.maxConcurrent);

      onProgress?.({
        phase: 'scraping',
        completed,
        total: entries.length,
        errors: errors.length,
        startedAt: start,
        currentUrl: this.llmsTxtParser.toMarkdownUrl(this.config.baseUrl, batch[0].path),
      });

      const results = await Promise.all(
        batch.map(async (entry) => {
          await this.delay(this.config.requestDelayMs);
          return this.scrapeMarkdownFile(entry);
        })
      );

      for (let j = 0; j < results.length; j++) {
        completed++;
        const page = results[j];
        if (page) {
          pages.push(page);
        } else {
          errors.push(batch[j].path);
        }
      }
    }

    onProgress?.({
      phase: 'complete',
      completed: entries.length,
      total: entries.length,
      errors: errors.length,
      startedAt: start,
      errorMessages: errors.slice(0, 10),
    });

    this.logger.info('Markdown scrape complete', {
      totalPages: pages.length,
      errors: errors.length,
    });

    return pages;
  }

  /**
   * Scrape all HTML pages (fallback method)
   */
  private async scrapeAllHtml(
    onProgress?: (progress: ScrapingProgress) => void,
    startedAt?: string
  ): Promise<ScrapedPage[]> {
    const start = startedAt || new Date().toISOString();
    const errors: string[] = [];

    const urls = await this.discoverPages(onProgress);

    this.logger.info('Starting HTML scrape', { totalUrls: urls.length });

    const pages: ScrapedPage[] = [];
    let completed = 0;

    // Scrape in batches
    for (let i = 0; i < urls.length; i += this.config.maxConcurrent) {
      const batch = urls.slice(i, i + this.config.maxConcurrent);

      onProgress?.({
        phase: 'scraping',
        completed,
        total: urls.length,
        errors: errors.length,
        startedAt: start,
        currentUrl: batch[0],
      });

      const results = await Promise.all(
        batch.map(async (url) => {
          await this.delay(this.config.requestDelayMs);
          return this.scrapePage(url);
        })
      );

      for (const page of results) {
        completed++;
        if (page) {
          pages.push(page);
        } else {
          errors.push(batch[results.indexOf(page)]);
        }
      }
    }

    onProgress?.({
      phase: 'complete',
      completed: urls.length,
      total: urls.length,
      errors: errors.length,
      startedAt: start,
      errorMessages: errors.slice(0, 10),
    });

    this.logger.info('HTML scrape complete', {
      totalPages: pages.length,
      errors: errors.length,
    });

    return pages;
  }

  /**
   * Delay helper
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Clear visited URLs (for re-scraping)
   */
  clearCache(): void {
    this.visitedUrls.clear();
  }
}
