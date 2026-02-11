import type { Logger } from '@axinom/mcp-framework';

/**
 * Sitemap parser - extracts URLs from sitemap.xml
 */
export class SitemapParser {
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger.child({ component: 'SitemapParser' });
  }

  /**
   * Fetch and parse sitemap.xml
   */
  async parse(sitemapUrl: string): Promise<string[]> {
    this.logger.info('Fetching sitemap', { url: sitemapUrl });

    try {
      const response = await fetch(sitemapUrl, {
        headers: {
          'User-Agent': 'AMCP-DocsBot/1.0',
          Accept: 'application/xml, text/xml',
        },
      });

      if (!response.ok) {
        this.logger.warn('Sitemap fetch failed', {
          url: sitemapUrl,
          status: response.status,
        });
        return [];
      }

      const xml = await response.text();
      return this.extractUrls(xml);
    } catch (error) {
      this.logger.error('Sitemap fetch error', {
        url: sitemapUrl,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  }

  /**
   * Extract URLs from sitemap XML
   */
  private extractUrls(xml: string): string[] {
    const urls: string[] = [];

    // Match <loc>...</loc> tags
    const locRegex = /<loc>([^<]+)<\/loc>/g;
    let match;

    while ((match = locRegex.exec(xml)) !== null) {
      const url = match[1].trim();
      if (url) {
        urls.push(url);
      }
    }

    // Check for nested sitemaps (sitemap index)
    const sitemapRegex = /<sitemap>[\s\S]*?<loc>([^<]+)<\/loc>[\s\S]*?<\/sitemap>/g;
    const nestedSitemaps: string[] = [];

    while ((match = sitemapRegex.exec(xml)) !== null) {
      nestedSitemaps.push(match[1].trim());
    }

    this.logger.info('Sitemap parsed', {
      urlCount: urls.length,
      nestedSitemaps: nestedSitemaps.length,
    });

    return urls;
  }

  /**
   * Try common sitemap locations
   */
  async discoverSitemap(baseUrl: string): Promise<string | null> {
    const commonPaths = [
      '/sitemap.xml',
      '/sitemap_index.xml',
      '/sitemap/sitemap.xml',
    ];

    for (const path of commonPaths) {
      const url = new URL(path, baseUrl).toString();
      try {
        const response = await fetch(url, { method: 'HEAD' });
        if (response.ok) {
          this.logger.info('Sitemap discovered', { url });
          return url;
        }
      } catch {
        // Continue to next path
      }
    }

    this.logger.warn('No sitemap found', { baseUrl });
    return null;
  }
}
