import { Router } from 'express';
import type { OutreachDatabase } from '../db/database.js';
import type { SheetsService } from '../services/sheets/SheetsService.js';

export function createContactsRouter(
  db: OutreachDatabase,
  sheetsService: SheetsService
): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const contacts = db.listContacts({
      panel: req.query.panel ? String(req.query.panel) : undefined,
      draftStatus: req.query.draftStatus ? String(req.query.draftStatus) : undefined,
      priority: req.query.priority ? String(req.query.priority) : undefined,
      replyStatus: req.query.replyStatus ? String(req.query.replyStatus) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
      companyId: req.query.companyId ? Number(req.query.companyId) : undefined,
    });
    res.json(contacts);
  });

  router.post('/', (req, res) => {
    const { company_id, contact_name } = req.body || {};
    if (!company_id || !contact_name) {
      res.status(400).json({ error: 'company_id and contact_name are required.' });
      return;
    }
    const result = db.upsertContact(req.body);
    res.status(result.created ? 201 : 200).json(result.contact);
  });

  router.put('/:id', (req, res) => {
    const updated = db.updateContact(Number(req.params.id), req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    res.json(updated);
  });

  router.delete('/:id', (req, res) => {
    const ok = db.deleteContact(Number(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  router.get('/export/csv', (_req, res) => {
    const csv = db.exportCrmCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="medtech_outreach_crm.csv"');
    res.send(csv);
  });

  router.post('/import/csv', (req, res) => {
    const csvText = String(req.body?.csv || '');
    if (!csvText.trim()) {
      res.status(400).json({ error: 'CSV content is required.' });
      return;
    }
    const result = db.importCrmCsv(csvText);
    res.json(result);
  });

  router.post('/sheets/create', async (req, res) => {
    try {
      const result = await sheetsService.createSpreadsheet(req.body?.title);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/sheets/sync', async (_req, res) => {
    try {
      const result = await sheetsService.syncToSheet();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/sheets/import', async (_req, res) => {
    try {
      const result = await sheetsService.importFromSheet();
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
