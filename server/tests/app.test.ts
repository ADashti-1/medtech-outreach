import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.ts';

function createTestContext() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'medtech-test-'));
  return {
    tempDir,
    ...createApp({ dataDir: tempDir, dbPath: ':memory:' }),
  };
}

test('AuthManager redacts secrets and reports honest not_configured health', async () => {
  const { authManager, tempDir } = createTestContext();
  try {
    authManager.updateConfig({ geminiApiKey: 'AIzaSyTestSecretKey123456' });
    const redacted = authManager.getRedactedConfig();
    assert.equal(redacted.geminiApiKeySet, true);
    assert.ok(!redacted.geminiApiKey.includes('TestSecretKey'));

    authManager.updateConfig({ geminiApiKey: '' });
    // Empty/redacted preserves existing key; clear directly for health test
    const health = await authManager.checkHealth();
    assert.equal(health.apify.status, 'not_configured');
    assert.equal(health.gmail.status, 'not_configured');
    assert.equal(health.sheets.status, 'not_configured');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Database deduplicates contacts and round-trips 22-column CSV', () => {
  const { db, tempDir } = createTestContext();
  try {
    const company = db.upsertCompany({
      name: 'MedNova Robotics',
      industry: 'Surgical Robotics',
      website: 'https://mednova.example.com',
      panel_category: 'Medical Devices & Robotics',
    });

    const first = db.upsertContact({
      company_id: company.id,
      contact_name: 'Dr. Alice Chen',
      job_title: 'CEO',
      email: 'alice@mednova.example.com',
      email_source: 'https://mednova.example.com/team',
      email_verified_status: 'verified_public',
      email_body: 'Line 1\nLine 2, with comma',
    });
    assert.equal(first.created, true);

    const dup = db.upsertContact({
      company_id: company.id,
      contact_name: 'Alice Chen',
      email: 'ALICE@mednova.example.com',
    });
    assert.equal(dup.created, false);
    assert.equal(db.listContacts().length, 1);

    const csv = db.exportCrmCsv();
    assert.ok(csv.includes('Company,Industry,Website,Panel category'));
    assert.ok(csv.includes('"Line 1\nLine 2, with comma"'));

    const imported = db.importCrmCsv(csv);
    assert.equal(imported.contactsImported, 1);
    assert.equal(db.listContacts().length, 1);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('GmailService enforces Draft-Only mode, verified email, and explicit approval guards', () => {
  const { db, authManager, gmail, tempDir } = createTestContext();
  try {
    const company = db.upsertCompany({ name: 'BioPulse' });
    const { contact } = db.upsertContact({
      company_id: company.id,
      contact_name: 'Bob Smith',
      email: 'bob@biopulse.example.com',
      email_verified_status: 'unverified',
      email_subject: 'Hello',
      email_body: 'Body',
      draft_status: 'approved',
    });

    assert.throws(() => gmail.validateSendEligibility(contact, { explicitApproval: true }), /Draft-Only/i);

    authManager.updateConfig({ draftOnlyMode: false });
    assert.throws(() => gmail.validateSendEligibility(contact, { explicitApproval: false }), /Explicit human approval/i);
    assert.throws(() => gmail.validateSendEligibility(contact, { explicitApproval: true }), /unverified/i);

    const verified = db.updateContact(contact.id, { email_verified_status: 'verified_public' })!;
    assert.doesNotThrow(() => gmail.validateSendEligibility(verified, { explicitApproval: true }));

    const declined = db.updateContact(contact.id, { reply_status: 'declined' })!;
    assert.throws(() => gmail.validateSendEligibility(declined, { explicitApproval: true }), /declined/i);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('ReplyTracker filters due follow-ups and excludes declined/opted-out contacts', () => {
  const { db, tracker, tempDir } = createTestContext();
  try {
    const company = db.upsertCompany({ name: 'CareAI' });
    db.upsertContact({
      company_id: company.id,
      contact_name: 'Due Contact',
      draft_status: 'sent',
      sent_date: '2026-01-01',
      follow_up_date: '2026-01-05',
      reply_status: 'none',
    });
    db.upsertContact({
      company_id: company.id,
      contact_name: 'Declined Contact',
      draft_status: 'sent',
      sent_date: '2026-01-01',
      follow_up_date: '2026-01-05',
      reply_status: 'declined',
    });

    const due = tracker.getDueFollowUps('2026-01-10');
    assert.equal(due.length, 1);
    assert.equal(due[0].contact_name, 'Due Contact');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
