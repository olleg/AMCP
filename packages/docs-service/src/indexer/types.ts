export interface IndexedDocument {
  id: string;
  url: string;
  title: string;
  content: string;
  category?: string;
  keywords: string[];
  lastIndexed: string;
  lastModified?: string;
  description?: string;
  breadcrumbs?: string[];
}

export interface SearchOptions {
  limit?: number;
  category?: string;
}

export interface SearchResult {
  document: IndexedDocument;
  relevanceScore: number;
  matchedTerms: string[];
  excerpt: string;
}

export interface IndexStats {
  totalPages: number;
  totalContentSize: number;
  lastFullIndex: string | null;
  categories: Record<string, number>;
}
