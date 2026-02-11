export interface ScrapedPage {
  url: string;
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

export interface ScraperConfig {
  baseUrl: string;
  userAgent: string;
  requestDelayMs: number;
  maxConcurrent: number;
  timeoutMs: number;
}

export interface ScrapingProgress {
  phase: 'discovering' | 'scraping' | 'indexing' | 'complete' | 'error';
  currentUrl?: string;
  completed: number;
  total: number;
  errors: number;
  startedAt: string;
  errorMessages?: string[];
}
