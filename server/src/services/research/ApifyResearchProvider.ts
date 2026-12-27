import type { ApifyClient } from 'apify-client';
import type { AuthManager } from '../../auth/AuthManager.js';
import type { CompanyRecord } from '../../db/database.js';
import type {
  CompanyResearchResult,
  DiscoveredContact,
  ResearchProvider,
} from './ResearchProvider.js';
import { withRetry } from './retry.js';

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const GENERIC_PREFIXES = ['noreply', 'no-reply', 'donotreply', 'privacy', 'legal', 'support'];

export class ApifyResearchProvider implements ResearchProvider {
  public readonly name = 'apify';
  private readonly authManager: AuthManager;

  constructor(authManager: AuthManager) {
    this.authManager = authManager;
  }

  private async fetchAllDatasetItems(
    client: ApifyClient,
    datasetId: string,
    maxItems = 200
  ): Promise<Array<Record<string, unknown>>> {
    const items: Array<Record<string, unknown>> = [];
    let offset = 0;
    const limit = 100;

    while (items.length < maxItems) {
      const page = await withRetry(() =>
        client.dataset(datasetId).listItems({ offset, limit })
      );
      if (!page.items || page.items.length === 0) break;
      items.push(...(page.items as Array<Record<string, unknown>>));
      if (page.items.length < limit) break;
      offset += page.items.length;
    }
    return items.slice(0, maxItems);
  }

  async researchCompany(company: CompanyRecord): Promise<CompanyResearchResult> {
    const client = this.authManager.getApifyClient();
    const config = this.authManager.getConfig();

    const pagesCrawled: CompanyResearchResult['pagesCrawled'] = [];
    const searchSnippets: CompanyResearchResult['searchSnippets'] = [];
    const discoveredContacts: DiscoveredContact[] = [];
    const warnings: string[] = [];

    const seenEmails = new Set<string>();
    const addEmailContact = (
      email: string,
      sourceUrl: string,
      name = '',
      title = '',
      profileUrl = '',
      confidence: 'high' | 'medium' | 'low' = 'medium'
    ) => {
      const clean = email.trim().toLowerCase();
      if (!clean || seenEmails.has(clean)) return;
      if (GENERIC_PREFIXES.some((p) => clean.startsWith(`${p}@`))) return;
      seenEmails.add(clean);
      const inferredName =
        name ||
        clean
          .split('@')[0]
          .replace(/[._-]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
      discoveredContacts.push({
        contact_name: inferredName,
        job_title: title || 'Public Contact',
        email: clean,
        email_verified_status: 'verified_public',
        email_source: sourceUrl,
        profile_url: profileUrl,
        contact_confidence: confidence,
      });
    };

    // 1. Official website crawl (respecting robots.txt and capped pages for cost efficiency)
    if (company.website && config.apifyWebsiteActorId) {
      try {
        const run = await withRetry(() =>
          client.actor(config.apifyWebsiteActorId).call(
            {
              startUrls: [{ url: company.website }],
              maxCrawlPages: 8,
              maxCrawlDepth: 2,
              respectRobotsTxtFile: true,
              crawlerType: 'cheerio',
            },
            { waitSecs: 120 }
          )
        );
        if (run.defaultDatasetId) {
          const items = await this.fetchAllDatasetItems(client, run.defaultDatasetId, 20);
          for (const item of items) {
            const url = String(item.url || company.website);
            const title = String(item.metadata && typeof item.metadata === 'object'
              ? (item.metadata as Record<string, unknown>).title || ''
              : item.title || '');
            const text = String(item.text || item.markdown || '');
            pagesCrawled.push({
              url,
              title,
              textSnippet: text.slice(0, 2500),
            });
            const matches = text.match(EMAIL_REGEX) || [];
            for (const email of matches) {
              addEmailContact(email, url, '', '', '', 'medium');
            }
          }
        }
      } catch (err) {
        warnings.push(
          `Website crawler (${config.apifyWebsiteActorId}) failed: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }

    // 2. Public contact info actor on official website
    if (company.website && config.apifyContactActorId) {
      try {
        const run = await withRetry(() =>
          client.actor(config.apifyContactActorId).call(
            {
              startUrls: [{ url: company.website }],
              maxRequestsPerStartUrl: 10,
              sameDomain: true,
            },
            { waitSecs: 90 }
          )
        );
        if (run.defaultDatasetId) {
          const items = await this.fetchAllDatasetItems(client, run.defaultDatasetId, 30);
          for (const item of items) {
            const sourceUrl = String(item.url || company.website);
            const emails = Array.isArray(item.emails) ? item.emails : [];
            const linkedIns = Array.isArray(item.linkedIns) ? item.linkedIns : [];
            const profile = linkedIns[0] ? String(linkedIns[0]) : '';
            for (const email of emails) {
              addEmailContact(String(email), sourceUrl, '', '', profile, 'high');
            }
          }
        }
      } catch (err) {
        warnings.push(
          `Contact scraper (${config.apifyContactActorId}) failed: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }

    // 3. Public Google Search for leadership & MedTech activities
    if (config.apifySearchActorId) {
      try {
        const query = `"${company.name}" (CEO OR Founder OR "Head of Talent" OR "Product Manager") MedTech`;
        const run = await withRetry(() =>
          client.actor(config.apifySearchActorId).call(
            {
              queries: query,
              maxPagesPerQuery: 1,
              resultsPerPage: 8,
            },
            { waitSecs: 90 }
          )
        );
        if (run.defaultDatasetId) {
          const items = await this.fetchAllDatasetItems(client, run.defaultDatasetId, 10);
          for (const item of items) {
            const organic = Array.isArray(item.organicResults) ? item.organicResults : [];
            for (const res of organic as Array<Record<string, unknown>>) {
              searchSnippets.push({
                title: String(res.title || ''),
                url: String(res.url || ''),
                description: String(res.description || ''),
              });
            }
          }
        }
      } catch (err) {
        warnings.push(
          `Search scraper (${config.apifySearchActorId}) failed: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }

    const websiteSummaryText = pagesCrawled
      .map((p) => `[${p.url}] ${p.title}\n${p.textSnippet}`)
      .join('\n\n')
      .slice(0, 12000);

    return {
      websiteSummaryText,
      pagesCrawled,
      searchSnippets,
      discoveredContacts,
      warnings,
    };
  }
}
