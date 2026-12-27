import type { AuthManager } from '../../auth/AuthManager.js';
import type { CompanyRecord, OutreachDatabase } from '../../db/database.js';
import type { CompanyResearchResult, ResearchProvider } from './ResearchProvider.js';

export class ResearchPipeline {
  private readonly db: OutreachDatabase;
  private readonly authManager: AuthManager;
  private readonly provider: ResearchProvider;

  constructor(db: OutreachDatabase, authManager: AuthManager, provider: ResearchProvider) {
    this.db = db;
    this.authManager = authManager;
    this.provider = provider;
  }

  async researchCompany(
    companyId: number,
    options: { forceRefresh?: boolean } = {}
  ): Promise<{ company: CompanyRecord; cached: boolean; result?: CompanyResearchResult }> {
    const company = this.db.getCompany(companyId);
    if (!company) {
      throw new Error(`Company ${companyId} not found.`);
    }

    if (!options.forceRefresh && company.last_researched_at && company.raw_research_json) {
      return {
        company,
        cached: true,
        result: JSON.parse(company.raw_research_json) as CompanyResearchResult,
      };
    }

    this.db.updateCompany(companyId, { research_status: 'researching' });

    try {
      const result = await this.provider.researchCompany(company);

      for (const contact of result.discoveredContacts) {
        this.db.upsertContact({
          company_id: company.id,
          contact_name: contact.contact_name,
          job_title: contact.job_title,
          email: contact.email,
          email_verified_status: contact.email_verified_status,
          email_source: contact.email_source,
          profile_url: contact.profile_url,
          contact_confidence: contact.contact_confidence,
          notes: contact.notes || '',
        });
      }

      const updated = this.db.updateCompany(company.id, {
        research_status: 'researched',
        raw_research_json: JSON.stringify(result),
        last_researched_at: new Date().toISOString(),
      })!;

      this.db.log(
        this.provider.name,
        result.warnings.length > 0 ? 'warn' : 'info',
        'research_company',
        `Researched ${company.name}: ${result.pagesCrawled.length} pages, ${result.discoveredContacts.length} contacts.`,
        result.warnings.length > 0 ? { warnings: result.warnings } : undefined
      );

      return { company: updated, cached: false, result };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.db.updateCompany(company.id, { research_status: 'error' });
      this.db.log(this.provider.name, 'error', 'research_company', `Failed for ${company.name}: ${message}`);
      throw err;
    }
  }

  async researchBatch(options: { forceRefresh?: boolean; limit?: number } = {}) {
    const maxPerRun = options.limit ?? this.authManager.getConfig().maxCompaniesPerRun ?? 5;
    const companies = this.db
      .listCompanies()
      .filter((c) => options.forceRefresh || c.research_status === 'pending' || c.research_status === 'error')
      .slice(0, maxPerRun);

    const summary: Array<{ companyId: number; name: string; status: string; cached?: boolean; error?: string }> = [];
    for (const company of companies) {
      try {
        const res = await this.researchCompany(company.id, { forceRefresh: options.forceRefresh });
        summary.push({ companyId: company.id, name: company.name, status: 'ok', cached: res.cached });
      } catch (err) {
        summary.push({
          companyId: company.id,
          name: company.name,
          status: 'error',
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return summary;
  }
}
