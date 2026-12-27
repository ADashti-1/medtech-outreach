# MedTech Summit Automated Outreach System

Full-stack TypeScript outreach CRM integrating **Google Gemini (`@google/genai`)**, **Apify (`apify-client`)**, **Gmail**, and **Google Sheets (`googleapis`)** with a human-approved sending workflow.

## Quick Start

```bash
cd C:\Users\aryan\medtech-outreach
npm run build
npm start
```

Open `http://localhost:3001` in your browser.

## Initial Setup in the UI (Settings & Health)

1. **Gemini API Key**: Obtain an API key from **Google AI Studio** (note: a Google AI Pro subscription is separate from Gemini API access) and paste it in Settings.
2. **Apify API Token**: Paste your Apify API token in Settings.
3. **Google OAuth 2.0 (Gmail & Sheets)**: Enter your Google Cloud OAuth Client ID and Client Secret (with redirect URI `http://localhost:3001/api/auth/google/callback`), save, and click **Connect Google Account**.
4. **Draft-Only Mode**: Enabled by default so you can safely research companies, generate emails, and create real Gmail drafts without sending any emails until you explicitly disable Draft-Only Mode.
