import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { ApifyClient } from 'apify-client';
import { google } from 'googleapis';

export type OAuth2Client = InstanceType<typeof google.auth.OAuth2>;
export type Credentials = Parameters<OAuth2Client['setCredentials']>[0];

export interface SummitConfig {
  name: string;
  university: string;
  date: string;
  location: string;
  senderName: string;
  senderRole: string;
  panels: [string, string, string, string];
}

export interface StoredConfig {
  geminiApiKey: string;
  geminiModel: string;
  apifyApiToken: string;
  apifyWebsiteActorId: string;
  apifySearchActorId: string;
  apifyContactActorId: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUri: string;
  googleSheetId: string;
  defaultSenderAccount: string;
  draftOnlyMode: boolean;
  maxCompaniesPerRun: number;
  followUpIntervalDays: number;
  summitConfig: SummitConfig;
}

export interface ConnectedGoogleAccount {
  email: string;
  tokens: Credentials;
  connectedAt: string;
}

export interface IntegrationStatus {
  status: 'connected' | 'not_configured' | 'error';
  message: string;
  details?: Record<string, unknown>;
}

export interface HealthReport {
  gemini: IntegrationStatus;
  apify: IntegrationStatus;
  gmail: IntegrationStatus & { accounts: Array<{ email: string; status: string; message?: string }> };
  sheets: IntegrationStatus;
}

const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/userinfo.email',
];

export function redactSecret(value: string): string {
  if (!value) return '';
  if (value.length <= 8) return '••••••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

export class AuthManager {
  private readonly dataDir: string;
  private readonly configPath: string;
  private readonly tokensPath: string;
  private readonly keyPath: string;
  private config: StoredConfig;
  private accounts: Record<string, ConnectedGoogleAccount> = {};

  constructor(dataDir?: string) {
    this.dataDir = dataDir || path.resolve(process.cwd(), '..', 'data');
    this.configPath = path.join(this.dataDir, 'config.json');
    this.tokensPath = path.join(this.dataDir, 'tokens.json');
    this.keyPath = path.join(this.dataDir, '.secret.key');
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.config = this.loadConfig();
    this.accounts = this.loadTokens();
  }

  private getOrCreateEncryptionKey(): Buffer {
    if (fs.existsSync(this.keyPath)) {
      const hex = fs.readFileSync(this.keyPath, 'utf8').trim();
      return Buffer.from(hex, 'hex');
    }
    const key = crypto.randomBytes(32);
    fs.writeFileSync(this.keyPath, key.toString('hex'), { mode: 0o600 });
    return key;
  }

  private encrypt(text: string): string {
    const key = this.getOrCreateEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return JSON.stringify({
      iv: iv.toString('hex'),
      tag: tag.toString('hex'),
      data: encrypted.toString('hex'),
    });
  }

  private decrypt(payload: string): string {
    const key = this.getOrCreateEncryptionKey();
    const { iv, tag, data } = JSON.parse(payload) as { iv: string; tag: string; data: string };
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'hex')), decipher.final()]).toString('utf8');
  }

  private defaultConfig(): StoredConfig {
    return {
      geminiApiKey: process.env.GEMINI_API_KEY || '',
      geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      apifyApiToken: process.env.APIFY_API_TOKEN || '',
      apifyWebsiteActorId: process.env.APIFY_WEBSITE_ACTOR_ID || 'apify/website-content-crawler',
      apifySearchActorId: process.env.APIFY_SEARCH_ACTOR_ID || 'apify/google-search-scraper',
      apifyContactActorId: process.env.APIFY_CONTACT_ACTOR_ID || 'vdrmota/contact-info-scraper',
      googleClientId: process.env.GOOGLE_CLIENT_ID || '',
      googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      googleRedirectUri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/auth/google/callback',
      googleSheetId: process.env.GOOGLE_SHEET_ID || '',
      defaultSenderAccount: '',
      draftOnlyMode: process.env.DRAFT_ONLY_MODE !== 'false',
      maxCompaniesPerRun: Number(process.env.MAX_COMPANIES_PER_RUN || 5),
      followUpIntervalDays: Number(process.env.FOLLOW_UP_INTERVAL_DAYS || 5),
      summitConfig: {
        name: 'University MedTech Summit',
        university: 'University MedTech Society',
        date: 'Spring 2026',
        location: 'Main Campus Auditorium',
        senderName: 'Outreach Team',
        senderRole: 'Industry Partnerships Lead',
        panels: [
          'AI & Digital Health',
          'Medical Devices & Robotics',
          'Biotech & Diagnostics',
          'MedTech Talent & Careers',
        ],
      },
    };
  }

  private loadConfig(): StoredConfig {
    const defaults = this.defaultConfig();
    if (!fs.existsSync(this.configPath)) {
      return defaults;
    }
    try {
      const saved = JSON.parse(fs.readFileSync(this.configPath, 'utf8')) as Partial<StoredConfig>;
      return {
        ...defaults,
        ...saved,
        summitConfig: {
          ...defaults.summitConfig,
          ...(saved.summitConfig || {}),
        },
      };
    } catch {
      return defaults;
    }
  }

  private saveConfig(): void {
    fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 2), { mode: 0o600 });
  }

  private loadTokens(): Record<string, ConnectedGoogleAccount> {
    if (!fs.existsSync(this.tokensPath)) return {};
    try {
      const raw = fs.readFileSync(this.tokensPath, 'utf8');
      return JSON.parse(this.decrypt(raw)) as Record<string, ConnectedGoogleAccount>;
    } catch {
      return {};
    }
  }

  private saveTokens(): void {
    const encrypted = this.encrypt(JSON.stringify(this.accounts));
    fs.writeFileSync(this.tokensPath, encrypted, { mode: 0o600 });
  }

  getConfig(): StoredConfig {
    return this.config;
  }

  getRedactedConfig() {
    return {
      geminiApiKey: redactSecret(this.config.geminiApiKey),
      geminiApiKeySet: Boolean(this.config.geminiApiKey),
      geminiModel: this.config.geminiModel,
      apifyApiToken: redactSecret(this.config.apifyApiToken),
      apifyApiTokenSet: Boolean(this.config.apifyApiToken),
      apifyWebsiteActorId: this.config.apifyWebsiteActorId,
      apifySearchActorId: this.config.apifySearchActorId,
      apifyContactActorId: this.config.apifyContactActorId,
      googleClientId: this.config.googleClientId,
      googleClientSecret: redactSecret(this.config.googleClientSecret),
      googleClientSecretSet: Boolean(this.config.googleClientSecret),
      googleRedirectUri: this.config.googleRedirectUri,
      googleSheetId: this.config.googleSheetId,
      defaultSenderAccount: this.config.defaultSenderAccount,
      connectedAccounts: Object.values(this.accounts).map((a) => ({
        email: a.email,
        connectedAt: a.connectedAt,
      })),
      draftOnlyMode: this.config.draftOnlyMode,
      maxCompaniesPerRun: this.config.maxCompaniesPerRun,
      followUpIntervalDays: this.config.followUpIntervalDays,
      summitConfig: this.config.summitConfig,
    };
  }

  updateConfig(patch: Partial<StoredConfig>): StoredConfig {
    const next: StoredConfig = {
      ...this.config,
      ...patch,
      summitConfig: patch.summitConfig
        ? { ...this.config.summitConfig, ...patch.summitConfig }
        : this.config.summitConfig,
    };
    // Preserve existing secrets if UI sends empty or redacted placeholder
    if (patch.geminiApiKey !== undefined && (!patch.geminiApiKey || patch.geminiApiKey.includes('••••'))) {
      next.geminiApiKey = this.config.geminiApiKey;
    }
    if (patch.apifyApiToken !== undefined && (!patch.apifyApiToken || patch.apifyApiToken.includes('••••'))) {
      next.apifyApiToken = this.config.apifyApiToken;
    }
    if (patch.googleClientSecret !== undefined && (!patch.googleClientSecret || patch.googleClientSecret.includes('••••'))) {
      next.googleClientSecret = this.config.googleClientSecret;
    }
    this.config = next;
    this.saveConfig();
    return this.config;
  }

  getGeminiClient(): GoogleGenAI {
    if (!this.config.geminiApiKey) {
      throw new Error(
        'Gemini API key is not configured. Obtain an API key from Google AI Studio (separate from a Google AI Pro subscription) and add it in Settings.'
      );
    }
    return new GoogleGenAI({ apiKey: this.config.geminiApiKey });
  }

  getApifyClient(): ApifyClient {
    if (!this.config.apifyApiToken) {
      throw new Error('Apify API token is not configured. Add your Apify token in Settings.');
    }
    return new ApifyClient({ token: this.config.apifyApiToken });
  }

  private createOAuthClient(): OAuth2Client {
    if (!this.config.googleClientId || !this.config.googleClientSecret) {
      throw new Error('Google OAuth Client ID and Client Secret are not configured.');
    }
    return new google.auth.OAuth2(
      this.config.googleClientId,
      this.config.googleClientSecret,
      this.config.googleRedirectUri
    );
  }

  getGoogleAuthUrl(): string {
    const oauth2Client = this.createOAuthClient();
    return oauth2Client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: GOOGLE_SCOPES,
    });
  }

  async handleGoogleOAuthCallback(code: string): Promise<ConnectedGoogleAccount> {
    const oauth2Client = this.createOAuthClient();
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const { data } = await oauth2.userinfo.get();
    if (!data.email) {
      throw new Error('Could not retrieve email address from Google OAuth userinfo.');
    }

    const account: ConnectedGoogleAccount = {
      email: data.email,
      tokens,
      connectedAt: new Date().toISOString(),
    };
    this.accounts[data.email] = account;
    this.saveTokens();

    if (!this.config.defaultSenderAccount) {
      this.config.defaultSenderAccount = data.email;
      this.saveConfig();
    }
    return account;
  }

  disconnectGoogleAccount(email: string): void {
    delete this.accounts[email];
    this.saveTokens();
    if (this.config.defaultSenderAccount === email) {
      this.config.defaultSenderAccount = Object.keys(this.accounts)[0] || '';
      this.saveConfig();
    }
  }

  getConnectedEmails(): string[] {
    return Object.keys(this.accounts);
  }

  getOAuth2Client(email?: string): OAuth2Client {
    const targetEmail = email || this.config.defaultSenderAccount || Object.keys(this.accounts)[0];
    if (!targetEmail || !this.accounts[targetEmail]) {
      throw new Error('No connected Google account found. Please authorise a Google account in Settings.');
    }
    const oauth2Client = this.createOAuthClient();
    oauth2Client.setCredentials(this.accounts[targetEmail].tokens);
    oauth2Client.on('tokens', (newTokens) => {
      this.accounts[targetEmail].tokens = {
        ...this.accounts[targetEmail].tokens,
        ...newTokens,
      };
      this.saveTokens();
    });
    return oauth2Client;
  }

  async checkHealth(): Promise<HealthReport> {
    const report: HealthReport = {
      gemini: { status: 'not_configured', message: 'Gemini API key not set.' },
      apify: { status: 'not_configured', message: 'Apify API token not set.' },
      gmail: { status: 'not_configured', message: 'No Google accounts connected.', accounts: [] },
      sheets: { status: 'not_configured', message: 'Google Sheet ID or Google account not configured.' },
    };

    if (this.config.geminiApiKey) {
      try {
        const ai = this.getGeminiClient();
        await ai.models.get({ model: this.config.geminiModel });
        report.gemini = {
          status: 'connected',
          message: `Connected (${this.config.geminiModel})`,
        };
      } catch (err) {
        report.gemini = {
          status: 'error',
          message: err instanceof Error ? err.message : 'Gemini connection failed',
        };
      }
    }

    if (this.config.apifyApiToken) {
      try {
        const client = this.getApifyClient();
        const user = await client.user().get();
        report.apify = {
          status: 'connected',
          message: `Connected as ${user?.username || 'Apify user'}`,
        };
      } catch (err) {
        report.apify = {
          status: 'error',
          message: err instanceof Error ? err.message : 'Apify connection failed',
        };
      }
    }

    const emails = this.getConnectedEmails();
    if (emails.length > 0) {
      const accountResults: Array<{ email: string; status: string; message?: string }> = [];
      let anyConnected = false;
      for (const email of emails) {
        try {
          const auth = this.getOAuth2Client(email);
          const gmail = google.gmail({ version: 'v1', auth });
          await gmail.users.getProfile({ userId: 'me' });
          accountResults.push({ email, status: 'connected' });
          anyConnected = true;
        } catch (err) {
          accountResults.push({
            email,
            status: 'error',
            message: err instanceof Error ? err.message : 'Gmail profile check failed',
          });
        }
      }
      report.gmail = {
        status: anyConnected ? 'connected' : 'error',
        message: anyConnected
          ? `${accountResults.filter((a) => a.status === 'connected').length} account(s) connected`
          : 'Connected accounts failed verification',
        accounts: accountResults,
      };
    }

    if (this.config.googleSheetId && emails.length > 0) {
      try {
        const auth = this.getOAuth2Client();
        const sheets = google.sheets({ version: 'v4', auth });
        const res = await sheets.spreadsheets.get({
          spreadsheetId: this.config.googleSheetId,
          fields: 'properties.title',
        });
        report.sheets = {
          status: 'connected',
          message: `Connected to "${res.data.properties?.title || 'Spreadsheet'}"`,
        };
      } catch (err) {
        report.sheets = {
          status: 'error',
          message: err instanceof Error ? err.message : 'Google Sheets check failed',
        };
      }
    }

    return report;
  }
}
