import * as cheerio from 'cheerio';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CheerioElement = cheerio.Cheerio<any>;

export interface ParsedContent {
  title: string;
  content: string;
  links: string[];
  metadata: {
    description?: string;
    keywords?: string[];
    lastModified?: string;
    breadcrumbs?: string[];
    category?: string;
  };
}

/**
 * HTML Parser - extracts content from documentation pages
 */
export class HtmlParser {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  /**
   * Parse HTML content into structured data
   */
  parse(html: string, url: string): ParsedContent {
    const $ = cheerio.load(html);

    // Remove unwanted elements
    $('nav, footer, script, style, .sidebar, .toc, .navigation, header, .header').remove();
    $('[class*="sidebar"]').remove();
    $('[class*="navigation"]').remove();
    $('[class*="menu"]').remove();

    // Extract title
    const title = this.extractTitle($);

    // Extract main content
    const content = this.extractContent($);

    // Extract links
    const links = this.extractLinks($, url);

    // Extract metadata
    const metadata = this.extractMetadata($, url);

    return {
      title,
      content,
      links,
      metadata,
    };
  }

  /**
   * Extract page title
   */
  private extractTitle($: cheerio.CheerioAPI): string {
    // Try various title sources
    const h1 = $('h1').first().text().trim();
    if (h1) return h1;

    const title = $('title').text().trim();
    if (title) {
      // Remove common suffixes like " | Axinom Docs"
      return title.split('|')[0].split('-')[0].trim();
    }

    const ogTitle = $('meta[property="og:title"]').attr('content');
    if (ogTitle) return ogTitle.trim();

    return 'Untitled';
  }

  /**
   * Extract main content as markdown-like text
   */
  private extractContent($: cheerio.CheerioAPI): string {
    // Try to find main content container
    let mainContent = $('main, article, .content, .documentation, [role="main"]').first();

    if (mainContent.length === 0) {
      mainContent = $('body');
    }

    // Convert to markdown-like format
    return this.htmlToMarkdown($, mainContent);
  }

  /**
   * Convert HTML to markdown-like text
   */
  private htmlToMarkdown($: cheerio.CheerioAPI, element: CheerioElement): string {
    const lines: string[] = [];

    const processNode = (el: CheerioElement): void => {
      el.contents().each((_, node) => {
        if (node.type === 'text') {
          const text = $(node).text().trim();
          if (text) {
            lines.push(text);
          }
        } else if (node.type === 'tag') {
          const $node = $(node);
          const tagName = node.name.toLowerCase();

          switch (tagName) {
            case 'h1':
              lines.push(`\n# ${$node.text().trim()}\n`);
              break;
            case 'h2':
              lines.push(`\n## ${$node.text().trim()}\n`);
              break;
            case 'h3':
              lines.push(`\n### ${$node.text().trim()}\n`);
              break;
            case 'h4':
              lines.push(`\n#### ${$node.text().trim()}\n`);
              break;
            case 'h5':
            case 'h6':
              lines.push(`\n##### ${$node.text().trim()}\n`);
              break;
            case 'p':
              lines.push(`\n${$node.text().trim()}\n`);
              break;
            case 'pre':
            case 'code':
              lines.push(`\n\`\`\`\n${$node.text().trim()}\n\`\`\`\n`);
              break;
            case 'ul':
            case 'ol':
              $node.children('li').each((i, li) => {
                const prefix = tagName === 'ol' ? `${i + 1}.` : '-';
                lines.push(`${prefix} ${$(li).text().trim()}`);
              });
              lines.push('');
              break;
            case 'table':
              lines.push('\n[Table content]\n');
              processNode($node);
              break;
            case 'a':
              const href = $node.attr('href');
              const text = $node.text().trim();
              if (href && text) {
                lines.push(`[${text}](${href})`);
              } else if (text) {
                lines.push(text);
              }
              break;
            case 'br':
              lines.push('\n');
              break;
            case 'strong':
            case 'b':
              lines.push(`**${$node.text().trim()}**`);
              break;
            case 'em':
            case 'i':
              lines.push(`*${$node.text().trim()}*`);
              break;
            case 'div':
            case 'section':
            case 'article':
              processNode($node);
              break;
            default:
              // For other tags, just process children
              processNode($node);
          }
        }
      });
    };

    processNode(element);

    // Clean up the result
    return lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n') // Remove excessive newlines
      .replace(/^\s+|\s+$/g, '') // Trim
      .replace(/\n +/g, '\n'); // Remove leading spaces on lines
  }

  /**
   * Extract internal links
   */
  private extractLinks($: cheerio.CheerioAPI, currentUrl: string): string[] {
    const links: Set<string> = new Set();
    const baseUrlObj = new URL(this.baseUrl);

    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');
      if (!href) return;

      try {
        // Resolve relative URLs
        const absoluteUrl = new URL(href, currentUrl);

        // Only include links from the same domain
        if (absoluteUrl.hostname === baseUrlObj.hostname) {
          // Remove hash and query params for deduplication
          absoluteUrl.hash = '';
          absoluteUrl.search = '';

          // Skip non-documentation links
          const path = absoluteUrl.pathname;
          if (
            !path.endsWith('.pdf') &&
            !path.endsWith('.zip') &&
            !path.endsWith('.png') &&
            !path.endsWith('.jpg') &&
            !path.endsWith('.gif') &&
            !path.startsWith('/api/') &&
            !path.startsWith('/login') &&
            !path.startsWith('/logout')
          ) {
            links.add(absoluteUrl.toString());
          }
        }
      } catch {
        // Invalid URL, skip
      }
    });

    return Array.from(links);
  }

  /**
   * Extract metadata
   */
  private extractMetadata(
    $: cheerio.CheerioAPI,
    url: string
  ): ParsedContent['metadata'] {
    const metadata: ParsedContent['metadata'] = {};

    // Description
    const description =
      $('meta[name="description"]').attr('content') ||
      $('meta[property="og:description"]').attr('content');
    if (description) {
      metadata.description = description.trim();
    }

    // Keywords
    const keywords = $('meta[name="keywords"]').attr('content');
    if (keywords) {
      metadata.keywords = keywords.split(',').map((k) => k.trim());
    }

    // Last modified
    const lastModified =
      $('meta[name="last-modified"]').attr('content') ||
      $('time[datetime]').attr('datetime');
    if (lastModified) {
      metadata.lastModified = lastModified;
    }

    // Breadcrumbs
    const breadcrumbs: string[] = [];
    $('.breadcrumb a, [class*="breadcrumb"] a, nav[aria-label="breadcrumb"] a').each(
      (_, el) => {
        const text = $(el).text().trim();
        if (text) breadcrumbs.push(text);
      }
    );
    if (breadcrumbs.length > 0) {
      metadata.breadcrumbs = breadcrumbs;
    }

    // Category from URL path
    try {
      const urlObj = new URL(url);
      const pathParts = urlObj.pathname.split('/').filter(Boolean);
      if (pathParts.length > 0) {
        metadata.category = pathParts[0];
      }
    } catch {
      // Invalid URL
    }

    return metadata;
  }
}
