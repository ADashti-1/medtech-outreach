import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { AuthManager } from './auth/AuthManager.js';
import { OutreachDatabase } from './db/database.js';
import { ApifyResearchProvider } from './services/research/ApifyResearchProvider.js';
import { ResearchPipeline } from './services/research/ResearchPipeline.js';
import { GeminiService } from './services/gemini/GeminiService.js';
import { GmailService } from './services/gmail/GmailService.js';
import { ReplyTracker } from './services/gmail/ReplyTracker.js';
import { SheetsService } from './services/sheets/SheetsService.js';
import { createAuthRouter } from './routes/auth.js';
import { createCompaniesRouter } from './routes/companies.js';
import { createContactsRouter } from './routes/contacts.js';
import { createOutreachRouter } from './routes/outreach.js';
import { createRepliesRouter } from './routes/replies.js';

export interface AppContext {
  app: express.Express;
  authManager: AuthManager;
  db: OutreachDatabase;
  pipeline: ResearchPipeline;
  gemini: GeminiService;
  gmail: GmailService;
  tracker: ReplyTracker;
  sheets: SheetsService;
}

export function createApp(options: { dataDir?: string; dbPath?: string } = {}): AppContext {
  const authManager = new AuthManager(options.dataDir);
  const db = new OutreachDatabase(options.dbPath);
  const provider = new ApifyResearchProvider(authManager);
  const pipeline = new ResearchPipeline(db, authManager, provider);
  const gemini = new GeminiService(authManager, db);
  const gmail = new GmailService(authManager, db);
  const tracker = new ReplyTracker(authManager, db, gemini, gmail);
  const sheets = new SheetsService(authManager, db);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.use('/api/auth', createAuthRouter(authManager, db));
  app.use('/api/companies', createCompaniesRouter(db, pipeline));
  app.use('/api/contacts', createContactsRouter(db, sheets));
  app.use('/api/outreach', createOutreachRouter(db, gemini, gmail));
  app.use('/api/replies', createRepliesRouter(db, tracker, gmail));

  const clientDist = path.resolve(process.cwd(), '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return { app, authManager, db, pipeline, gemini, gmail, tracker, sheets };
}
