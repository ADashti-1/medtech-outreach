import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_EMAIL_TEMPLATES, type EmailTemplateRecord } from '../data/defaultTemplates.js';

export interface CompanyRecord {
  id: number;
  name: string;
  industry: string;
  website: string;
  panel_category: string;
  research_status: 'pending' | 'researching' | 'researched' | 'analysed' | 'error';
  research_summary: string;
  products_tech: string;
  summit_fit: string;
  raw_research_json: string;
  last_researched_at: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface ContactRecord {
  id: number;
  company_id: number;
  company_name?: string;
  industry?: string;
  website?: string;
  panel_category?: string;
  research_summary?: string;
  contact_name: string;
  job_title: string;
  email: string;
  email_verified_status: 'verified_public' | 'unverified' | 'unknown';
  email_source: string;
  profile_url: string;
  personalisation_notes: string;
  public_achievements: string;
  suggested_angle: string;
  gemini_relevance_score: number;
  contact_confidence: string;
  outreach_priority: 'High' | 'Medium' | 'Low';
  email_subject: string;
  email_body: string;
  template_key: string;
  email_tone: string;
  sender_account: string;
  draft_status: 'none' | 'generated' | 'edited' | 'approved' | 'draft_created' | 'sent';
  gmail_draft_id: string;
  gmail_message_id: string;
  gmail_thread_id: string;
  sent_date: string;
  reply_status:
    | 'none'
    | 'interested'
    | 'declined'
    | 'more_info'
    | 'redirected'
    | 'out_of_office'
    | 'unclear'
    | 'opted_out';
  reply_snippet: string;
  reply_suggested_response: string;
  follow_up_date: string;
  follow_up_count: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface IntegrationLogRecord {
  id: number;
  integration: string;
  level: 'info' | 'warn' | 'error';
  action: string;
  message: string;
  details_json: string;
  created_at: string;
}

export const CRM_CSV_HEADERS = [
  'Company',
  'Industry',
  'Website',
  'Panel category',
  'Contact name',
  'Job title',
  'Email',
  'Email source',
  'LinkedIn/public profile URL',
  'Company research',
  'Personalisation notes',
  'Gemini relevance score',
  'Contact confidence',
  'Outreach priority',
  'Email subject',
  'Email body',
  'Sender account',
  'Draft status',
  'Sent date',
  'Reply status',
  'Follow-up date',
  'Notes',
] as const;

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export class OutreachDatabase {
  public readonly db: DatabaseSync;

  constructor(dbPath?: string) {
    const targetPath = dbPath || path.resolve(process.cwd(), '..', 'data', 'medtech_outreach.db');
    if (targetPath !== ':memory:') {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    }
    this.db = new DatabaseSync(targetPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedTemplates();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS companies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        industry TEXT NOT NULL DEFAULT '',
        website TEXT NOT NULL DEFAULT '',
        panel_category TEXT NOT NULL DEFAULT '',
        research_status TEXT NOT NULL DEFAULT 'pending',
        research_summary TEXT NOT NULL DEFAULT '',
        products_tech TEXT NOT NULL DEFAULT '',
        summit_fit TEXT NOT NULL DEFAULT '',
        raw_research_json TEXT NOT NULL DEFAULT '',
        last_researched_at TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        contact_name TEXT NOT NULL,
        job_title TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        email_verified_status TEXT NOT NULL DEFAULT 'unknown',
        email_source TEXT NOT NULL DEFAULT '',
        profile_url TEXT NOT NULL DEFAULT '',
        personalisation_notes TEXT NOT NULL DEFAULT '',
        public_achievements TEXT NOT NULL DEFAULT 'Unknown',
        suggested_angle TEXT NOT NULL DEFAULT '',
        gemini_relevance_score INTEGER NOT NULL DEFAULT 0,
        contact_confidence TEXT NOT NULL DEFAULT 'medium',
        outreach_priority TEXT NOT NULL DEFAULT 'Medium',
        email_subject TEXT NOT NULL DEFAULT '',
        email_body TEXT NOT NULL DEFAULT '',
        template_key TEXT NOT NULL DEFAULT 'founder_ceo',
        email_tone TEXT NOT NULL DEFAULT 'professional',
        sender_account TEXT NOT NULL DEFAULT '',
        draft_status TEXT NOT NULL DEFAULT 'none',
        gmail_draft_id TEXT NOT NULL DEFAULT '',
        gmail_message_id TEXT NOT NULL DEFAULT '',
        gmail_thread_id TEXT NOT NULL DEFAULT '',
        sent_date TEXT NOT NULL DEFAULT '',
        reply_status TEXT NOT NULL DEFAULT 'none',
        reply_snippet TEXT NOT NULL DEFAULT '',
        reply_suggested_response TEXT NOT NULL DEFAULT '',
        follow_up_date TEXT NOT NULL DEFAULT '',
        follow_up_count INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(lower(email));
      CREATE INDEX IF NOT EXISTS idx_contacts_company ON contacts(company_id);

      CREATE TABLE IF NOT EXISTS email_templates (
        key TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        audience TEXT NOT NULL,
        subject_template TEXT NOT NULL,
        body_template TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS integration_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        integration TEXT NOT NULL,
        level TEXT NOT NULL,
        action TEXT NOT NULL,
        message TEXT NOT NULL,
        details_json TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  private seedTemplates(): void {
    const insert = this.db.prepare(`
      INSERT OR IGNORE INTO email_templates (key, name, audience, subject_template, body_template)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const tpl of DEFAULT_EMAIL_TEMPLATES) {
      insert.run(tpl.key, tpl.name, tpl.audience, tpl.subject_template, tpl.body_template);
    }
  }

  log(
    integration: string,
    level: 'info' | 'warn' | 'error',
    action: string,
    message: string,
    details?: unknown
  ): void {
    this.db
      .prepare(
        `INSERT INTO integration_logs (integration, level, action, message, details_json) VALUES (?, ?, ?, ?, ?)`
      )
      .run(integration, level, action, message, details ? JSON.stringify(details) : '');
  }

  getLogs(limit = 100): IntegrationLogRecord[] {
    return this.db
      .prepare(`SELECT * FROM integration_logs ORDER BY id DESC LIMIT ?`)
      .all(limit) as unknown as IntegrationLogRecord[];
  }

  // --- Companies ---
  listCompanies(): CompanyRecord[] {
    return this.db.prepare(`SELECT * FROM companies ORDER BY id DESC`).all() as unknown as CompanyRecord[];
  }

  getCompany(id: number): CompanyRecord | undefined {
    return this.db.prepare(`SELECT * FROM companies WHERE id = ?`).get(id) as unknown as CompanyRecord | undefined;
  }

  getCompanyByName(name: string): CompanyRecord | undefined {
    return this.db
      .prepare(`SELECT * FROM companies WHERE lower(name) = lower(?)`)
      .get(name.trim()) as unknown as CompanyRecord | undefined;
  }

  upsertCompany(input: {
    name: string;
    industry?: string;
    website?: string;
    panel_category?: string;
    notes?: string;
  }): CompanyRecord {
    const cleanName = input.name.trim();
    const existing = this.getCompanyByName(cleanName);
    if (existing) {
      this.db
        .prepare(
          `UPDATE companies SET
            industry = COALESCE(NULLIF(?, ''), industry),
            website = COALESCE(NULLIF(?, ''), website),
            panel_category = COALESCE(NULLIF(?, ''), panel_category),
            notes = COALESCE(NULLIF(?, ''), notes),
            updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(
          input.industry || '',
          input.website || '',
          input.panel_category || '',
          input.notes || '',
          existing.id
        );
      return this.getCompany(existing.id)!;
    }

    const res = this.db
      .prepare(
        `INSERT INTO companies (name, industry, website, panel_category, notes) VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        cleanName,
        input.industry || '',
        input.website || '',
        input.panel_category || '',
        input.notes || ''
      );
    return this.getCompany(Number(res.lastInsertRowid))!;
  }

  updateCompany(id: number, patch: Partial<CompanyRecord>): CompanyRecord | undefined {
    const existing = this.getCompany(id);
    if (!existing) return undefined;
    const allowed: Array<keyof CompanyRecord> = [
      'name',
      'industry',
      'website',
      'panel_category',
      'research_status',
      'research_summary',
      'products_tech',
      'summit_fit',
      'raw_research_json',
      'last_researched_at',
      'notes',
    ];
    const sets: string[] = [];
    const values: Array<string | number> = [];
    for (const key of allowed) {
      if (patch[key] !== undefined) {
        sets.push(`${key} = ?`);
        values.push(String(patch[key]));
      }
    }
    if (sets.length === 0) return existing;
    sets.push(`updated_at = datetime('now')`);
    values.push(id);
    this.db.prepare(`UPDATE companies SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    return this.getCompany(id);
  }

  deleteCompany(id: number): boolean {
    const res = this.db.prepare(`DELETE FROM companies WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  // --- Contacts ---
  listContacts(filters?: {
    panel?: string;
    draftStatus?: string;
    priority?: string;
    replyStatus?: string;
    search?: string;
    companyId?: number;
  }): ContactRecord[] {
    const where: string[] = [];
    const params: Array<string | number> = [];

    if (filters?.panel) {
      where.push(`c.panel_category = ?`);
      params.push(filters.panel);
    }
    if (filters?.draftStatus) {
      where.push(`ct.draft_status = ?`);
      params.push(filters.draftStatus);
    }
    if (filters?.priority) {
      where.push(`ct.outreach_priority = ?`);
      params.push(filters.priority);
    }
    if (filters?.replyStatus) {
      where.push(`ct.reply_status = ?`);
      params.push(filters.replyStatus);
    }
    if (filters?.companyId) {
      where.push(`ct.company_id = ?`);
      params.push(filters.companyId);
    }
    if (filters?.search) {
      const q = `%${filters.search.trim()}%`;
      where.push(
        `(ct.contact_name LIKE ? OR ct.job_title LIKE ? OR ct.email LIKE ? OR c.name LIKE ? OR c.industry LIKE ?)`
      );
      params.push(q, q, q, q, q);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    return this.db
      .prepare(
        `SELECT ct.*, c.name AS company_name, c.industry, c.website, c.panel_category, c.research_summary
         FROM contacts ct
         JOIN companies c ON c.id = ct.company_id
         ${whereSql}
         ORDER BY ct.gemini_relevance_score DESC, ct.id DESC`
      )
      .all(...params) as unknown as ContactRecord[];
  }

  getContact(id: number): ContactRecord | undefined {
    return this.db
      .prepare(
        `SELECT ct.*, c.name AS company_name, c.industry, c.website, c.panel_category, c.research_summary
         FROM contacts ct
         JOIN companies c ON c.id = ct.company_id
         WHERE ct.id = ?`
      )
      .get(id) as unknown as ContactRecord | undefined;
  }

  findDuplicateContact(companyId: number, contactName: string, email?: string): ContactRecord | undefined {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (cleanEmail) {
      const byEmail = this.db
        .prepare(`SELECT * FROM contacts WHERE lower(email) = ?`)
        .get(cleanEmail) as unknown as ContactRecord | undefined;
      if (byEmail) return byEmail;
    }
    return this.db
      .prepare(`SELECT * FROM contacts WHERE company_id = ? AND lower(contact_name) = lower(?)`)
      .get(companyId, contactName.trim()) as unknown as ContactRecord | undefined;
  }

  upsertContact(input: Partial<ContactRecord> & { company_id: number; contact_name: string }): {
    contact: ContactRecord;
    created: boolean;
  } {
    const existing = this.findDuplicateContact(input.company_id, input.contact_name, input.email);
    if (existing) {
      const updated = this.updateContact(existing.id, input)!;
      return { contact: updated, created: false };
    }

    const email = (input.email || '').trim();
    const verifiedStatus =
      input.email_verified_status || (email && input.email_source ? 'verified_public' : 'unknown');

    const res = this.db
      .prepare(
        `INSERT INTO contacts (
          company_id, contact_name, job_title, email, email_verified_status, email_source,
          profile_url, personalisation_notes, public_achievements, suggested_angle,
          gemini_relevance_score, contact_confidence, outreach_priority,
          email_subject, email_body, template_key, email_tone, sender_account,
          draft_status, sent_date, reply_status, follow_up_date, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.company_id,
        input.contact_name.trim(),
        input.job_title || '',
        email,
        verifiedStatus,
        input.email_source || '',
        input.profile_url || '',
        input.personalisation_notes || '',
        input.public_achievements || 'Unknown',
        input.suggested_angle || '',
        input.gemini_relevance_score ?? 0,
        input.contact_confidence || 'medium',
        input.outreach_priority || 'Medium',
        input.email_subject || '',
        input.email_body || '',
        input.template_key || 'founder_ceo',
        input.email_tone || 'professional',
        input.sender_account || '',
        input.draft_status || 'none',
        input.sent_date || '',
        input.reply_status || 'none',
        input.follow_up_date || '',
        input.notes || ''
      );

    return { contact: this.getContact(Number(res.lastInsertRowid))!, created: true };
  }

  updateContact(id: number, patch: Partial<ContactRecord>): ContactRecord | undefined {
    const existing = this.getContact(id);
    if (!existing) return undefined;
    const allowed: Array<keyof ContactRecord> = [
      'contact_name',
      'job_title',
      'email',
      'email_verified_status',
      'email_source',
      'profile_url',
      'personalisation_notes',
      'public_achievements',
      'suggested_angle',
      'gemini_relevance_score',
      'contact_confidence',
      'outreach_priority',
      'email_subject',
      'email_body',
      'template_key',
      'email_tone',
      'sender_account',
      'draft_status',
      'gmail_draft_id',
      'gmail_message_id',
      'gmail_thread_id',
      'sent_date',
      'reply_status',
      'reply_snippet',
      'reply_suggested_response',
      'follow_up_date',
      'follow_up_count',
      'notes',
    ];
    const sets: string[] = [];
    const values: Array<string | number> = [];
    for (const key of allowed) {
      if (patch[key] !== undefined) {
        sets.push(`${key} = ?`);
        values.push(patch[key] as string | number);
      }
    }
    if (sets.length === 0) return existing;
    sets.push(`updated_at = datetime('now')`);
    values.push(id);
    this.db.prepare(`UPDATE contacts SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    return this.getContact(id);
  }

  deleteContact(id: number): boolean {
    const res = this.db.prepare(`DELETE FROM contacts WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  // --- Templates ---
  listTemplates(): EmailTemplateRecord[] {
    return this.db.prepare(`SELECT * FROM email_templates ORDER BY key`).all() as unknown as EmailTemplateRecord[];
  }

  getTemplate(key: string): EmailTemplateRecord | undefined {
    return this.db
      .prepare(`SELECT * FROM email_templates WHERE key = ?`)
      .get(key) as unknown as EmailTemplateRecord | undefined;
  }

  updateTemplate(
    key: string,
    patch: { name?: string; audience?: string; subject_template?: string; body_template?: string }
  ): EmailTemplateRecord | undefined {
    const existing = this.getTemplate(key);
    if (!existing) return undefined;
    this.db
      .prepare(
        `UPDATE email_templates SET
          name = COALESCE(?, name),
          audience = COALESCE(?, audience),
          subject_template = COALESCE(?, subject_template),
          body_template = COALESCE(?, body_template),
          updated_at = datetime('now')
         WHERE key = ?`
      )
      .run(
        patch.name ?? null,
        patch.audience ?? null,
        patch.subject_template ?? null,
        patch.body_template ?? null,
        key
      );
    return this.getTemplate(key);
  }

  // --- CSV Export / Import ---
  exportCrmCsv(): string {
    const contacts = this.listContacts();
    const lines: string[] = [CRM_CSV_HEADERS.map(escapeCsvCell).join(',')];
    for (const c of contacts) {
      const row = [
        c.company_name || '',
        c.industry || '',
        c.website || '',
        c.panel_category || '',
        c.contact_name,
        c.job_title,
        c.email,
        c.email_source,
        c.profile_url,
        c.research_summary || '',
        c.personalisation_notes,
        c.gemini_relevance_score,
        c.contact_confidence,
        c.outreach_priority,
        c.email_subject,
        c.email_body,
        c.sender_account,
        c.draft_status,
        c.sent_date,
        c.reply_status,
        c.follow_up_date,
        c.notes,
      ];
      lines.push(row.map(escapeCsvCell).join(','));
    }
    return lines.join('\r\n');
  }

  importCrmCsv(csvText: string): { companiesCreated: number; contactsImported: number } {
    const rows = parseCsv(csvText);
    if (rows.length < 2) return { companiesCreated: 0, contactsImported: 0 };

    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const col = (r: string[], name: string): string => {
      const idx = headers.indexOf(name.toLowerCase());
      return idx >= 0 ? (r[idx] || '').trim() : '';
    };

    let companiesCreated = 0;
    let contactsImported = 0;

    for (const r of rows.slice(1)) {
      const companyName = col(r, 'Company');
      if (!companyName) continue;
      const existed = Boolean(this.getCompanyByName(companyName));
      const company = this.upsertCompany({
        name: companyName,
        industry: col(r, 'Industry'),
        website: col(r, 'Website'),
        panel_category: col(r, 'Panel category'),
      });
      if (!existed) companiesCreated++;

      const contactName = col(r, 'Contact name');
      if (contactName) {
        const email = col(r, 'Email');
        const emailSource = col(r, 'Email source');
        this.upsertContact({
          company_id: company.id,
          contact_name: contactName,
          job_title: col(r, 'Job title'),
          email,
          email_source: emailSource,
          email_verified_status: email && emailSource ? 'verified_public' : 'unknown',
          profile_url: col(r, 'LinkedIn/public profile URL'),
          personalisation_notes: col(r, 'Personalisation notes'),
          gemini_relevance_score: Number(col(r, 'Gemini relevance score') || 0),
          contact_confidence: col(r, 'Contact confidence') || 'medium',
          outreach_priority: (col(r, 'Outreach priority') as 'High' | 'Medium' | 'Low') || 'Medium',
          email_subject: col(r, 'Email subject'),
          email_body: col(r, 'Email body'),
          sender_account: col(r, 'Sender account'),
          draft_status: (col(r, 'Draft status') as ContactRecord['draft_status']) || 'none',
          sent_date: col(r, 'Sent date'),
          reply_status: (col(r, 'Reply status') as ContactRecord['reply_status']) || 'none',
          follow_up_date: col(r, 'Follow-up date'),
          notes: col(r, 'Notes'),
        });
        contactsImported++;
      }
    }

    return { companiesCreated, contactsImported };
  }
}
