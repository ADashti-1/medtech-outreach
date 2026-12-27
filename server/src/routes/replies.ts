import { Router } from 'express';
import type { OutreachDatabase } from '../db/database.js';
import type { GmailService } from '../services/gmail/GmailService.js';
import type { ReplyTracker } from '../services/gmail/ReplyTracker.js';

export function createRepliesRouter(
  db: OutreachDatabase,
  tracker: ReplyTracker,
  gmail: GmailService
): Router {
  const router = Router();

  router.post('/sync', async (_req, res) => {
    try {
      const result = await tracker.syncReplies();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/', (_req, res) => {
    const contacts = db
      .listContacts()
      .filter((c) => c.reply_status !== 'none' || c.draft_status === 'sent');
    res.json(contacts);
  });

  router.post('/:contactId/draft-reply', async (req, res) => {
    try {
      const contact = db.getContact(Number(req.params.contactId));
      if (!contact) {
        res.status(404).json({ error: 'Contact not found.' });
        return;
      }
      db.updateContact(contact.id, {
        email_subject: `Re: ${contact.email_subject}`,
        email_body: req.body?.body || contact.reply_suggested_response,
        draft_status: 'edited',
      });
      const drafted = await gmail.createOrUpdateDraft(contact.id, contact.sender_account);
      res.json(drafted);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/follow-ups', (_req, res) => {
    res.json(tracker.getDueFollowUps());
  });

  router.post('/:contactId/schedule-follow-up', (req, res) => {
    const followUpDate = String(req.body?.follow_up_date || '');
    if (!followUpDate) {
      res.status(400).json({ error: 'follow_up_date (YYYY-MM-DD) is required.' });
      return;
    }
    const updated = db.updateContact(Number(req.params.contactId), {
      follow_up_date: followUpDate,
    });
    if (!updated) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    res.json(updated);
  });

  router.post('/:contactId/draft-follow-up', async (req, res) => {
    try {
      const updated = await tracker.createFollowUpDraft(Number(req.params.contactId));
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
