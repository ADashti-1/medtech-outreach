import { Router } from 'express';
import type { OutreachDatabase } from '../db/database.js';
import type { GeminiService } from '../services/gemini/GeminiService.js';
import type { GmailService } from '../services/gmail/GmailService.js';

export function createOutreachRouter(
  db: OutreachDatabase,
  gemini: GeminiService,
  gmail: GmailService
): Router {
  const router = Router();

  router.post('/analyse-company/:companyId', async (req, res) => {
    try {
      const result = await gemini.analyseCompanyAndContacts(Number(req.params.companyId));
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/generate-email/:contactId', async (req, res) => {
    try {
      const updated = await gemini.generateOutreachEmail(Number(req.params.contactId), {
        templateKey: req.body?.templateKey,
        tone: req.body?.tone,
      });
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/approve/:contactId', (req, res) => {
    const contact = db.getContact(Number(req.params.contactId));
    if (!contact) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    const updated = db.updateContact(contact.id, {
      email_subject: req.body?.email_subject ?? contact.email_subject,
      email_body: req.body?.email_body ?? contact.email_body,
      sender_account: req.body?.sender_account ?? contact.sender_account,
      draft_status: 'approved',
    });
    res.json(updated);
  });

  router.post('/draft/:contactId', async (req, res) => {
    try {
      const updated = await gmail.createOrUpdateDraft(
        Number(req.params.contactId),
        req.body?.senderAccount
      );
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/send/:contactId', async (req, res) => {
    try {
      const updated = await gmail.sendApprovedEmail(Number(req.params.contactId), {
        explicitApproval: req.body?.explicitApproval === true,
        senderAccount: req.body?.senderAccount,
      });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/mark-contacted/:contactId', (req, res) => {
    const updated = db.updateContact(Number(req.params.contactId), {
      draft_status: 'sent',
      sent_date: req.body?.sent_date || new Date().toISOString().slice(0, 10),
    });
    if (!updated) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    res.json(updated);
  });

  router.get('/templates', (_req, res) => {
    res.json(db.listTemplates());
  });

  router.put('/templates/:key', (req, res) => {
    const updated = db.updateTemplate(req.params.key, req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Template not found.' });
      return;
    }
    res.json(updated);
  });

  return router;
}
