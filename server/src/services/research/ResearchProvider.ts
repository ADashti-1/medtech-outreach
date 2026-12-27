import type { CompanyRecord } from '../../db/database.js';

export interface DiscoveredContact {
  contact_name: string;
  job_title: string;
  email: string;
  email_verified_status: 'verified_public' | 'unverified' | 'unknown';
  email_source: string;
  profile_url: string;
  contact_confidence: 'high' | 'medium' | 'low';
  notes?: string;
}

export interface CompanyResearchResult {
  websiteSummaryText: string;
  pagesCrawled: Array<{ url: string; title: string; textSnippet: string }>;
  searchSnippets: Array<{ title: string; url: string; description: string }>;
  discoveredContacts: DiscoveredContact[];
  warnings: string[];
}

export interface ResearchProvider {
  readonly name: string;
  researchCompany(company: CompanyRecord): Promise<CompanyResearchResult>;
}
