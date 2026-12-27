import { google } from 'googleapis';
import type { AuthManager } from '../../auth/AuthManager.js';
import { CRM_CSV_HEADERS, type OutreachDatabase } from '../../db/database.js';

export class SheetsService {
  private readonly authManager: AuthManager;
  private readonly db: OutreachDatabase;

  constructor(authManager: AuthManager, db: OutreachDatabase) {
    this.authManager = authManager;
    this.db = db;
  }

  async createSpreadsheet(title = 'MedTech Summit Outreach CRM'): Promise<{ spreadsheetId: string; url: string }> {
    const auth = this.authManager.getOAuth2Client();
    const sheets = google.sheets({ version: 'v4', auth });

    const res = await sheets.spreadsheets.create({
      requestBody: {
        properties: { title },
        sheets: [{ properties: { title: 'Outreach CRM' } }],
      },
    });

    const spreadsheetId = res.data.spreadsheetId || '';
    if (!spreadsheetId) throw new Error('Failed to create Google Spreadsheet.');

    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: 'Outreach CRM!A1:V1',
      valueInputOption: 'RAW',
      requestBody: { values: [[...CRM_CSV_HEADERS]] },
    });

    this.authManager.updateConfig({ googleSheetId: spreadsheetId });
    this.db.log('sheets', 'info', 'create_sheet', `Created Google Sheet ${spreadsheetId}`);

    return {
      spreadsheetId,
      url: res.data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
    };
  }

  async syncToSheet(): Promise<{ rowsWritten: number; spreadsheetId: string }> {
    const spreadsheetId = this.authManager.getConfig().googleSheetId;
    if (!spreadsheetId) {
      throw new Error('Google Sheet ID is not configured. Create or link a Sheet in Settings.');
    }

    const auth = this.authManager.getOAuth2Client();
    const sheets = google.sheets({ version: 'v4', auth });
    const contacts = this.db.listContacts();

    const rows = contacts.map((c) => [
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
      String(c.gemini_relevance_score),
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
    ]);

    await sheets.spreadsheets.values.clear({
      spreadsheetId,
      range: 'A1:V1000',
    });

    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: 'A1',
      valueInputOption: 'RAW',
      requestBody: {
        values: [[...CRM_CSV_HEADERS], ...rows],
      },
    });

    this.db.log('sheets', 'info', 'sync_to_sheet', `Synced ${rows.length} contacts to Google Sheet.`);
    return { rowsWritten: rows.length, spreadsheetId };
  }

  async importFromSheet(): Promise<{ companiesCreated: number; contactsImported: number }> {
    const spreadsheetId = this.authManager.getConfig().googleSheetId;
    if (!spreadsheetId) {
      throw new Error('Google Sheet ID is not configured.');
    }

    const auth = this.authManager.getOAuth2Client();
    const sheets = google.sheets({ version: 'v4', auth });
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: 'A1:V1000',
    });

    const values = res.data.values || [];
    if (values.length < 2) return { companiesCreated: 0, contactsImported: 0 };

    const csvText = values
      .map((row) =>
        row
          .map((cell) => {
            const s = String(cell ?? '');
            return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(',')
      )
      .join('\r\n');

    return this.db.importCrmCsv(csvText);
  }
}
