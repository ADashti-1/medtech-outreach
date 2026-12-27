import { Router } from 'express';
import type { OutreachDatabase } from '../db/database.js';
import type { ResearchPipeline } from '../services/research/ResearchPipeline.js';

export function createCompaniesRouter(
  db: OutreachDatabase,
  pipeline: ResearchPipeline
): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const companies = db.listCompanies();
    const contacts = db.listContacts();
    const countMap = new Map<number, number>();
    for (const ct of contacts) {
      countMap.set(ct.company_id, (countMap.get(ct.company_id) || 0) + 1);
    }
    res.json(
      companies.map((c) => ({
        ...c,
        contact_count: countMap.get(c.id) || 0,
      }))
    );
  });

  router.post('/', (req, res) => {
    const { name, industry, website, panel_category, notes } = req.body || {};
    if (!name || !String(name).trim()) {
      res.status(400).json({ error: 'Company name is required.' });
      return;
    }
    const company = db.upsertCompany({ name, industry, website, panel_category, notes });
    res.status(201).json(company);
  });

  router.post('/bulk', (req, res) => {
    const items = Array.isArray(req.body?.companies) ? req.body.companies : [];
    const created = [];
    for (const item of items) {
      if (item?.name && String(item.name).trim()) {
        created.push(db.upsertCompany(item));
      }
    }
    res.status(201).json({ count: created.length, companies: created });
  });

  router.put('/:id', (req, res) => {
    const updated = db.updateCompany(Number(req.params.id), req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }
    res.json(updated);
  });

  router.delete('/:id', (req, res) => {
    const ok = db.deleteCompany(Number(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  router.post('/:id/research', async (req, res) => {
    try {
      const forceRefresh = Boolean(req.body?.forceRefresh);
      const result = await pipeline.researchCompany(Number(req.params.id), { forceRefresh });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/research-batch', async (req, res) => {
    try {
      const limit = req.body?.limit ? Number(req.body.limit) : undefined;
      const forceRefresh = Boolean(req.body?.forceRefresh);
      const summary = await pipeline.researchBatch({ limit, forceRefresh });
      res.json({ results: summary });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
