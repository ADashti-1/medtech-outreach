import { google } from 'googleapis';
import type { AuthManager } from '../../auth/AuthManager.js';
import type { ContactRecord, OutreachDatabase } from '../../db/database.js';

function encodeMimeEmail(params: {
  from: string;
  to: string;
  subject: string;
  body: string;
  threadId?: string;
}): string {
  const encodedSubject = `=?UTF-8?B?${Buffer.from(params.subject, 'utf8').toString('base64')}?=`;
  const lines = [
    `From: ${params.from}`,
    `To: ${params.to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.body, 'utf8').toString('base64'),
  ];
  return Buffer.from(lines.join('\r\n'), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export class GmailService {
  private readonly authManager: AuthManager;
  private readonly db: OutreachDatabase;

  constructor(authManager: AuthManager, db: OutreachDatabase) {
    this.authManager = authManager;
    this.db = db;
  }

  validateSendEligibility(
    contact: ContactRecord,
    options: { explicitApproval?: boolean }
  ): void {
    const config = this.authManager.getConfig();
    if (config.draftOnlyMode) {
      throw new Error(
        'System is currently in Draft-Only / Test Mode. Disable Draft-Only Mode in Settings before sending emails.'
      );
    }
    if (options.explicitApproval !== true) {
      throw new Error('Explicit human approval is required before sending any email.');
    }
    if (!contact.email) {
      throw new Error('Cannot send email: contact has no email address.');
    }
    if (contact.email_verified_status !== 'verified_public') {
      throw new Error(
        `Cannot send to unverified email address (${contact.email}). Verify the public email source first.`
      );
    }
    if (!contact.email_subject || !contact.email_body) {
      throw new Error('Cannot send email: subject and body are required.');
    }
    if (contact.draft_status === 'sent') {
      throw new Error('Email has already been sent to this contact.');
    }
    if (!['approved', 'draft_created'].includes(contact.draft_status)) {
      throw new Error('Email must be approved or drafted before sending.');
    }
    if (['declined', 'opted_out'].includes(contact.reply_status)) {
      throw new Error(`Cannot send email: contact has status "${contact.reply_status}".`);
    }
  }

  async createOrUpdateDraft(contactId: number, senderAccount?: string): Promise<ContactRecord> {
    const contact = this.db.getContact(contactId);
    if (!contact) throw new Error(`Contact ${contactId} not found.`);
    if (!contact.email) throw new Error('Contact has no email address.');
    if (!contact.email_subject || !contact.email_body) {
      throw new Error('Email subject and body must be generated or written before creating a Gmail draft.');
    }

    const sender =
      senderAccount ||
      contact.sender_account ||
      this.authManager.getConfig().defaultSenderAccount ||
      this.authManager.getConnectedEmails()[0];
    if (!sender) {
      throw new Error('No sender Google account selected or connected.');
    }

    const auth = this.authManager.getOAuth2Client(sender);
    const gmail = google.gmail({ version: 'v1', auth });

    const raw = encodeMimeEmail({
      from: sender,
      to: contact.email,
      subject: contact.email_subject,
      body: contact.email_body,
    });

    let draftId = contact.gmail_draft_id;
    if (draftId) {
      try {
        const res = await gmail.users.drafts.update({
          userId: 'me',
          id: draftId,
          requestBody: {
            message: {
              raw,
              threadId: contact.gmail_thread_id || undefined,
            },
          },
        });
        draftId = res.data.id || draftId;
      } catch {
        const res = await gmail.users.drafts.create({
          userId: 'me',
          requestBody: {
            message: {
              raw,
              threadId: contact.gmail_thread_id || undefined,
            },
          },
        });
        draftId = res.data.id || '';
      }
    } else {
      const res = await gmail.users.drafts.create({
        userId: 'me',
        requestBody: {
          message: {
            raw,
            threadId: contact.gmail_thread_id || undefined,
          },
        },
      });
      draftId = res.data.id || '';
    }

    const updated = this.db.updateContact(contact.id, {
      sender_account: sender,
      gmail_draft_id: draftId,
      draft_status: 'draft_created',
    })!;

    this.db.log('gmail', 'info', 'create_draft', `Created Gmail draft for ${contact.email} via ${sender}.`);
    return updated;
  }

  async sendApprovedEmail(
    contactId: number,
    options: { explicitApproval?: boolean; senderAccount?: string }
  ): Promise<ContactRecord> {
    const contact = this.db.getContact(contactId);
    if (!contact) throw new Error(`Contact ${contactId} not found.`);

    this.validateSendEligibility(contact, options);

    const sender =
      options.senderAccount ||
      contact.sender_account ||
      this.authManager.getConfig().defaultSenderAccount ||
      this.authManager.getConnectedEmails()[0];

    const auth = this.authManager.getOAuth2Client(sender);
    const gmail = google.gmail({ version: 'v1', auth });

    let messageId = '';
    let threadId = contact.gmail_thread_id || '';

    if (contact.gmail_draft_id) {
      const res = await gmail.users.drafts.send({
        userId: 'me',
        requestBody: { id: contact.gmail_draft_id },
      });
      messageId = res.data.id || '';
      threadId = res.data.threadId || threadId;
    } else {
      const raw = encodeMimeEmail({
        from: sender,
        to: contact.email,
        subject: contact.email_subject,
        body: contact.email_body,
      });
      const res = await gmail.users.messages.send({
        userId: 'me',
        requestBody: { raw },
      });
      messageId = res.data.id || '';
      threadId = res.data.threadId || threadId;
    }

    const now = new Date();
    const followUpDays = this.authManager.getConfig().followUpIntervalDays || 5;
    const followUpDate = new Date(now.getTime() + followUpDays * 86400000)
      .toISOString()
      .slice(0, 10);

    const updated = this.db.updateContact(contact.id, {
      sender_account: sender,
      draft_status: 'sent',
      gmail_message_id: messageId,
      gmail_thread_id: threadId,
      sent_date: now.toISOString().slice(0, 10),
      follow_up_date: contact.follow_up_date || followUpDate,
    })!;

    this.db.log('gmail', 'info', 'send_email', `Sent approved email to ${contact.email} via ${sender}.`);
    return updated;
  }
}
