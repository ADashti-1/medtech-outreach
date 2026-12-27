import { Router } from 'express';
import type { AuthManager } from '../auth/AuthManager.js';
import type { OutreachDatabase } from '../db/database.js';

export function createAuthRouter(authManager: AuthManager, db: OutreachDatabase): Router {
  const router = Router();

  router.get('/config', (_req, res) => {
    res.json(authManager.getRedactedConfig());
  });

  router.put('/config', (req, res) => {
    try {
      authManager.updateConfig(req.body || {});
      res.json(authManager.getRedactedConfig());
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/health', async (_req, res) => {
    try {
      const report = await authManager.checkHealth();
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/google/url', (_req, res) => {
    try {
      const url = authManager.getGoogleAuthUrl();
      res.json({ url });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/google/callback', async (req, res) => {
    const code = String(req.query.code || '');
    if (!code) {
      res.status(400).send('Missing OAuth code.');
      return;
    }
    try {
      const account = await authManager.handleGoogleOAuthCallback(code);
      db.log('gmail', 'info', 'oauth_connected', `Connected Google account ${account.email}`);
      const clientOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
      res.send(`
        <html><body style="font-family:sans-serif;padding:2rem;">
          <h2>Google Account Connected</h2>
          <p>Connected <strong>${account.email}</strong> for Gmail &amp; Google Sheets.</p>
          <p><a href="${clientOrigin}">Return to MedTech Outreach Dashboard</a></p>
          <script>setTimeout(() => window.close(), 1500);</script>
        </body></html>
      `);
    } catch (err) {
      res.status(500).send(`OAuth error: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  router.delete('/google/accounts/:email', (req, res) => {
    authManager.disconnectGoogleAccount(decodeURIComponent(req.params.email));
    res.json(authManager.getRedactedConfig());
  });

  router.get('/logs', (req, res) => {
    const limit = Number(req.query.limit || 100);
    res.json(db.getLogs(limit));
  });

  return router;
}
