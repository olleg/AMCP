import { createHash } from 'node:crypto';
import type { StorageAdapter, Logger } from '@axinom/mcp-framework';
import type { ScrapedPage } from '../scraper/types.js';
import type {
  IndexedDocument,
  SearchOptions,
  SearchResult,
  IndexStats,
} from './types.js';

const DOC_PREFIX = 'doc:';
const INDEX_PREFIX = 'index:';
const STATS_KEY = 'stats:index';

/**
 * Document indexer - stores and searches documentation in Redis
 */
export class DocsIndexer {
  private storage: StorageAdapter;
  private logger: Logger;

  constructor(storage: StorageAdapter, logger: Logger) {
    this.storage = storage;
    this.logger = logger.child({ component: 'DocsIndexer' });
  }

  /**
   * Generate document ID from URL
   */
  private generateId(url: string): string {
    return createHash('sha256').update(url).digest('hex').slice(0, 16);
  }

  /**
   * Tokenize text for search
   */
  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^\w\s-]/g, ' ')
      .split(/\s+/)
      .filter((word) => word.length > 2)
      .filter((word) => !this.isStopWord(word));
  }

  /**
   * Check if word is a stop word
   */
  private isStopWord(word: string): boolean {
    const stopWords = new Set([
      'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i',
      'it', 'for', 'not', 'on', 'with', 'he', 'as', 'you', 'do', 'at',
      'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say', 'her', 'she',
      'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what',
      'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me',
      'when', 'make', 'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take',
      'into', 'year', 'your', 'good', 'some', 'could', 'them', 'see', 'other', 'than',
      'then', 'now', 'look', 'only', 'come', 'its', 'over', 'think', 'also', 'back',
      'after', 'use', 'two', 'how', 'our', 'work', 'first', 'well', 'way', 'even',
      'new', 'want', 'because', 'any', 'these', 'give', 'day', 'most', 'us', 'is', 'are',
    ]);
    return stopWords.has(word);
  }

  /**
   * Extract keywords from page
   */
  private extractKeywords(page: ScrapedPage): string[] {
    const keywords = new Set<string>();

    // Add explicit keywords from metadata
    if (page.metadata.keywords) {
      for (const kw of page.metadata.keywords) {
        keywords.add(kw.toLowerCase());
      }
    }

    // Extract keywords from title
    const titleTokens = this.tokenize(page.title);
    for (const token of titleTokens) {
      keywords.add(token);
    }

    // Extract from breadcrumbs
    if (page.metadata.breadcrumbs) {
      for (const crumb of page.metadata.breadcrumbs) {
        const tokens = this.tokenize(crumb);
        for (const token of tokens) {
          keywords.add(token);
        }
      }
    }

    return Array.from(keywords);
  }

  /**
   * Index a scraped page
   */
  async indexPage(page: ScrapedPage): Promise<void> {
    const id = this.generateId(page.url);

    const doc: IndexedDocument = {
      id,
      url: page.url,
      title: page.title,
      content: page.content,
      category: page.metadata.category,
      keywords: this.extractKeywords(page),
      lastIndexed: new Date().toISOString(),
      lastModified: page.metadata.lastModified,
      description: page.metadata.description,
      breadcrumbs: page.metadata.breadcrumbs,
    };

    // Store document
    await this.storage.set(`${DOC_PREFIX}${id}`, doc);

    this.logger.debug('Indexed page', { id, url: page.url, title: page.title });
  }

  /**
   * Index multiple pages
   */
  async indexAll(pages: ScrapedPage[]): Promise<IndexStats> {
    this.logger.info('Starting bulk indexing', { totalPages: pages.length });

    let totalContentSize = 0;
    const categories: Record<string, number> = {};

    for (const page of pages) {
      await this.indexPage(page);
      totalContentSize += page.content.length;

      const category = page.metadata.category || 'uncategorized';
      categories[category] = (categories[category] || 0) + 1;
    }

    const stats: IndexStats = {
      totalPages: pages.length,
      totalContentSize,
      lastFullIndex: new Date().toISOString(),
      categories,
    };

    // Store stats
    await this.storage.set(STATS_KEY, stats);

    this.logger.info('Bulk indexing complete', { ...stats });

    return stats;
  }

  /**
   * Search documents
   */
  async search(query: string, options: SearchOptions = {}): Promise<SearchResult[]> {
    const { limit = 10, category } = options;
    const queryTerms = this.tokenize(query);

    if (queryTerms.length === 0) {
      return [];
    }

    this.logger.debug('Searching', { query, terms: queryTerms, options });

    // Get all document keys
    const keys = await this.storage.keys(`${DOC_PREFIX}*`);

    if (keys.length === 0) {
      return [];
    }

    // Fetch all documents
    const docs = await this.storage.mget<IndexedDocument>(keys);

    // Score and filter documents
    const results: SearchResult[] = [];

    for (const doc of docs) {
      if (!doc) continue;

      // Filter by category if specified
      if (category && doc.category !== category) {
        continue;
      }

      // Calculate relevance score
      const { score, matchedTerms, excerpt } = this.scoreDocument(doc, queryTerms);

      if (score > 0) {
        results.push({
          document: doc,
          relevanceScore: score,
          matchedTerms,
          excerpt,
        });
      }
    }

    // Sort by relevance
    results.sort((a, b) => b.relevanceScore - a.relevanceScore);

    // Limit results
    return results.slice(0, limit);
  }

  /**
   * Score a document against query terms
   */
  private scoreDocument(
    doc: IndexedDocument,
    queryTerms: string[]
  ): { score: number; matchedTerms: string[]; excerpt: string } {
    let score = 0;
    const matchedTerms: string[] = [];

    const titleLower = doc.title.toLowerCase();
    const contentLower = doc.content.toLowerCase();
    const keywordsLower = doc.keywords.map((k) => k.toLowerCase());

    for (const term of queryTerms) {
      // Title match (highest weight)
      if (titleLower.includes(term)) {
        score += 10;
        matchedTerms.push(term);
      }

      // Keyword match (high weight)
      if (keywordsLower.some((k) => k.includes(term))) {
        score += 5;
        if (!matchedTerms.includes(term)) {
          matchedTerms.push(term);
        }
      }

      // Content match (lower weight, but count occurrences)
      const contentMatches = (contentLower.match(new RegExp(term, 'g')) || []).length;
      if (contentMatches > 0) {
        score += Math.min(contentMatches, 5); // Cap at 5 to prevent spam
        if (!matchedTerms.includes(term)) {
          matchedTerms.push(term);
        }
      }

      // Description match
      if (doc.description?.toLowerCase().includes(term)) {
        score += 3;
        if (!matchedTerms.includes(term)) {
          matchedTerms.push(term);
        }
      }
    }

    // Bonus for matching all terms
    if (matchedTerms.length === queryTerms.length) {
      score *= 1.5;
    }

    // Generate excerpt
    const excerpt = this.generateExcerpt(doc.content, queryTerms);

    return { score, matchedTerms, excerpt };
  }

  /**
   * Generate excerpt with matched terms highlighted
   */
  private generateExcerpt(content: string, queryTerms: string[]): string {
    const contentLower = content.toLowerCase();
    const maxLength = 200;

    // Find first occurrence of any query term
    let bestPosition = -1;
    for (const term of queryTerms) {
      const pos = contentLower.indexOf(term);
      if (pos !== -1 && (bestPosition === -1 || pos < bestPosition)) {
        bestPosition = pos;
      }
    }

    // Extract excerpt around the match
    let start = 0;
    let end = maxLength;

    if (bestPosition !== -1) {
      start = Math.max(0, bestPosition - 50);
      end = Math.min(content.length, start + maxLength);
    }

    let excerpt = content.slice(start, end).trim();

    // Add ellipsis if truncated
    if (start > 0) excerpt = '...' + excerpt;
    if (end < content.length) excerpt = excerpt + '...';

    return excerpt;
  }

  /**
   * Get a specific page by ID or URL
   */
  async getPage(idOrUrl: string): Promise<IndexedDocument | null> {
    // Check if it's a URL or ID
    const id = idOrUrl.startsWith('http')
      ? this.generateId(idOrUrl)
      : idOrUrl;

    return this.storage.get<IndexedDocument>(`${DOC_PREFIX}${id}`);
  }

  /**
   * Get index statistics
   */
  async getStats(): Promise<IndexStats | null> {
    return this.storage.get<IndexStats>(STATS_KEY);
  }

  /**
   * Clear all indexed documents
   */
  async clearIndex(): Promise<void> {
    const keys = await this.storage.keys(`${DOC_PREFIX}*`);

    for (const key of keys) {
      await this.storage.delete(key);
    }

    await this.storage.delete(STATS_KEY);

    this.logger.info('Index cleared', { deletedKeys: keys.length });
  }

  /**
   * Get all categories
   */
  async getCategories(): Promise<string[]> {
    const stats = await this.getStats();
    return stats ? Object.keys(stats.categories) : [];
  }
}
