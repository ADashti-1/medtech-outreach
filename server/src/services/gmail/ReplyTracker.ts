import { google } from 'googleapis';
import type { AuthManager } from '../../auth/AuthManager.js';
import type { ContactRecord, OutreachDatabase } from '../../db/database.js';
import type { GeminiService } from '../gemini/GeminiService.js';
import type { GmailService } from './GmailService.js';

function decodeBase64Url(data?: string | null): string {
  if (!data) return '';
  const norm = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(norm, 'base64').toString('utf8');
}

function extractPlainText(payload: any): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      const text = extractPlainText(part);
      if (text) return text;
    }
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  return '';
}

export class ReplyTracker {
  private readonly authManager: AuthManager;
  private readonly db: OutreachDatabase;
  private readonly gemini: GeminiService;
  private readonly gmailService: GmailService;

  constructor(
    authManager: AuthManager,
    db: OutreachDatabase,
    gemini: GeminiService,
    gmailService: GmailService
  ) {
    this.authManager = authManager;
    this.db = db;
    this.gemini = gemini;
    this.gmailService = gmailService;
  }

  async syncReplies(): Promise<{ checked: number; repliesDetected: number }> {
    const sentContacts = this.db
      .listContacts({ draftStatus: 'sent' })
      .filter((c) => Boolean(c.gmail_thread_id));

    let checked = 0;
    let repliesDetected = 0;

    for (const contact of sentContacts) {
      checked++;
      const sender = contact.sender_account || this.authManager.getConfig().defaultSenderAccount;
      if (!sender) continue;

      try {
        const auth = this.authManager.getOAuth2Client(sender);
        const gmail = google.gmail({ version: 'v1', auth });
        const thread = await gmail.users.threads.get({
          userId: 'me',
          id: contact.gmail_thread_id,
        });

        const messages = thread.data.messages || [];
        const inbound = messages.filter((m) => {
          const fromHeader =
            m.payload?.headers?.find((h) => h.name?.toLowerCase() === 'from')?.value || '';
          return !fromHeader.toLowerCase().includes(sender.toLowerCase());
        });

        if (inbound.length > 0) {
          const latest = inbound[inbound.length - 1];
          const text = extractPlainText(latest.payload) || latest.snippet || '';
          const classification = await this.gemini.classifyReply(contact, text);
          this.db.updateContact(contact.id, {
            reply_status: classification.category,
            reply_snippet: text.slice(0, 500),
            reply_suggested_response: classification.suggestedResponse,
          });
          repliesDetected++;
        }
      } catch (err) {
        this.db.log(
          'gmail',
          'error',
          'sync_replies',
          `Failed checking thread for ${contact.email}: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }

    return { checked, repliesDetected };
  }

  getDueFollowUps(asOfDate?: string): ContactRecord[] {
    const today = asOfDate || new Date().toISOString().slice(0, 10);
    return this.db.listContacts({ draftStatus: 'sent' }).filter((c) => {
      if (!c.follow_up_date || c.follow_up_date > today) return false;
      if (!['none', 'out_of_office'].includes(c.reply_status)) return false;
      return true;
    });
  }

  async createFollowUpDraft(contactId: number): Promise<ContactRecord> {
    const contact = this.db.getContact(contactId);
    if (!contact) throw new Error(`Contact ${contactId} not found.`);
    if (['declined', 'opted_out'].includes(contact.reply_status)) {
      throw new Error(`Cannot create follow-up: contact status is "${contact.reply_status}".`);
    }
    if (!['none', 'out_of_office'].includes(contact.reply_status)) {
      throw new Error(
        `Contact already replied (${contact.reply_status}). Use reply draft instead of follow-up.`
      );
    }

    const generated = await this.gemini.generateFollowUpEmail(contact);
    const updated = this.db.updateContact(contact.id, {
      email_subject: generated.subject,
      email_body: generated.body,
      draft_status: 'generated',
      follow_up_count: (contact.follow_up_count || 0) + 1,
    })!;

    if (this.authManager.getConnectedEmails().length > 0 && contact.email) {
      return this.gmailService.createOrUpdateDraft(updated.id, contact.sender_account);
    }
    return updated;
  }
}
