import { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Download,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import { api } from './api';

type Tab = 'overview' | 'companies' | 'contacts' | 'studio' | 'replies' | 'settings';

interface Company {
  id: number;
  name: string;
  industry: string;
  website: string;
  panel_category: string;
  research_status: string;
  research_summary: string;
  products_tech: string;
  summit_fit: string;
  last_researched_at: string;
  contact_count?: number;
}

interface Contact {
  id: number;
  company_id: number;
  company_name: string;
  industry: string;
  website: string;
  panel_category: string;
  contact_name: string;
  job_title: string;
  email: string;
  email_verified_status: string;
  email_source: string;
  profile_url: string;
  personalisation_notes: string;
  public_achievements: string;
  suggested_angle: string;
  gemini_relevance_score: number;
  contact_confidence: string;
  outreach_priority: string;
  email_subject: string;
  email_body: string;
  template_key: string;
  email_tone: string;
  sender_account: string;
  draft_status: string;
  gmail_draft_id: string;
  sent_date: string;
  reply_status: string;
  reply_snippet: string;
  reply_suggested_response: string;
  follow_up_date: string;
  notes: string;
}

interface Template {
  key: string;
  name: string;
  audience: string;
  subject_template: string;
  body_template: string;
}

export default function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [toast, setToast] = useState<string>('');
  const [busy, setBusy] = useState<string>('');

  const [config, setConfig] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [followUps, setFollowUps] = useState<Contact[]>([]);
  const [logs, setLogs] = useState<any[]>([]);

  // Filters & forms
  const [search, setSearch] = useState('');
  const [panelFilter, setPanelFilter] = useState('');
  const [selectedContactId, setSelectedContactId] = useState<number | null>(null);
  const [newCompany, setNewCompany] = useState({ name: '', industry: '', website: '', panel_category: '' });
  const [bulkText, setBulkText] = useState('');
  const [batchLimit, setBatchLimit] = useState(5);

  // Settings form
  const [settingsForm, setSettingsForm] = useState<any>({});

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4500);
  };

  const loadAll = async () => {
    try {
      const [cfg, comps, cts, tpls, fups] = await Promise.all([
        api<any>('/api/auth/config'),
        api<Company[]>('/api/companies'),
        api<Contact[]>('/api/contacts'),
        api<Template[]>('/api/outreach/templates'),
        api<Contact[]>('/api/replies/follow-ups'),
      ]);
      setConfig(cfg);
      setSettingsForm(cfg);
      setCompanies(comps);
      setContacts(cts);
      setTemplates(tpls);
      setFollowUps(fups);
      if (!selectedContactId && cts.length > 0) setSelectedContactId(cts[0].id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load data');
    }
  };

  const loadHealthAndLogs = async () => {
    try {
      const [h, l] = await Promise.all([api('/api/auth/health'), api<any[]>('/api/auth/logs')]);
      setHealth(h);
      setLogs(l);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Health check failed');
    }
  };

  useEffect(() => {
    loadAll();
    loadHealthAndLogs();
  }, []);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy('');
    }
  };

  const selectedContact = contacts.find((c) => c.id === selectedContactId) || null;
  const panels: string[] = config?.summitConfig?.panels || [
    'AI & Digital Health',
    'Medical Devices & Robotics',
    'Biotech & Diagnostics',
    'MedTech Talent & Careers',
  ];

  const filteredContacts = contacts.filter((c) => {
    if (panelFilter && c.panel_category !== panelFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        c.contact_name.toLowerCase().includes(q) ||
        c.company_name.toLowerCase().includes(q) ||
        c.job_title.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          MedTech Outreach
          <span>{config?.summitConfig?.name || 'University MedTech Summit'}</span>
        </div>
        <button className={`nav-btn ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>
          <Activity size={16} /> Overview
        </button>
        <button className={`nav-btn ${tab === 'companies' ? 'active' : ''}`} onClick={() => setTab('companies')}>
          <Building2 size={16} /> Companies ({companies.length})
        </button>
        <button className={`nav-btn ${tab === 'contacts' ? 'active' : ''}`} onClick={() => setTab('contacts')}>
          <Users size={16} /> Contacts CRM ({contacts.length})
        </button>
        <button className={`nav-btn ${tab === 'studio' ? 'active' : ''}`} onClick={() => setTab('studio')}>
          <Mail size={16} /> Email Studio
        </button>
        <button className={`nav-btn ${tab === 'replies' ? 'active' : ''}`} onClick={() => setTab('replies')}>
          <MessageSquare size={16} /> Replies & Follow-ups
        </button>
        <button className={`nav-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
          <Settings size={16} /> Settings & Health
        </button>
      </aside>

      <main className="main">
        {config?.draftOnlyMode && (
          <div className="banner">
            <span>
              <strong>Draft-Only / Test Mode Active:</strong> Emails can be generated, reviewed, and saved as Gmail drafts, but sending is locked until you disable Draft-Only Mode in Settings.
            </span>
            <button className="sm secondary" onClick={() => setTab('settings')}>Settings</button>
          </div>
        )}

        {busy && <div className="banner" style={{ background: '#e0f2fe', borderColor: '#0284c7', color: '#075985' }}>Running: {busy}...</div>}

        {tab === 'overview' && (
          <div>
            <div className="between" style={{ marginBottom: 16 }}>
              <h2 style={{ margin: 0 }}>Outreach Overview</h2>
              <div className="row">
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={batchLimit}
                  onChange={(e) => setBatchLimit(Number(e.target.value))}
                  style={{ width: 70 }}
                  title="Max companies per run"
                />
                <button
                  onClick={() =>
                    runAction('Batch Research', async () => {
                      const res = await api<{ results: any[] }>('/api/companies/research-batch', {
                        method: 'POST',
                        body: JSON.stringify({ limit: batchLimit }),
                      });
                      notify(`Researched ${res.results.length} companies.`);
                    })
                  }
                >
                  <RefreshCw size={15} /> Research Next {batchLimit}
                </button>
              </div>
            </div>

            <div className="grid-4">
              <div className="card"><div className="muted">Target Companies</div><div className="stat-val">{companies.length}</div></div>
              <div className="card"><div className="muted">Identified Contacts</div><div className="stat-val">{contacts.length}</div></div>
              <div className="card"><div className="muted">Gmail Drafts Created</div><div className="stat-val">{contacts.filter((c) => c.draft_status === 'draft_created').length}</div></div>
              <div className="card"><div className="muted">Emails Sent</div><div className="stat-val">{contacts.filter((c) => c.draft_status === 'sent').length}</div></div>
            </div>

            <div className="card">
              <h3>Four Summit Panels</h3>
              <div className="grid-4" style={{ marginBottom: 0 }}>
                {panels.map((p) => (
                  <div key={p} className="card" style={{ marginBottom: 0, background: '#f8fafc' }}>
                    <strong>{p}</strong>
                    <div className="muted" style={{ marginTop: 6 }}>
                      {companies.filter((c) => c.panel_category === p).length} companies ·{' '}
                      {contacts.filter((c) => c.panel_category === p).length} contacts
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'companies' && (
          <div>
            <h2 style={{ marginTop: 0 }}>Companies & Apify Research</h2>
            <div className="grid-2">
              <div className="card">
                <h3>Add Target Company</h3>
                <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <input placeholder="Company Name *" value={newCompany.name} onChange={(e) => setNewCompany({ ...newCompany, name: e.target.value })} />
                  <input placeholder="Website (e.g. https://example.com)" value={newCompany.website} onChange={(e) => setNewCompany({ ...newCompany, website: e.target.value })} />
                  <input placeholder="Industry" value={newCompany.industry} onChange={(e) => setNewCompany({ ...newCompany, industry: e.target.value })} />
                  <select value={newCompany.panel_category} onChange={(e) => setNewCompany({ ...newCompany, panel_category: e.target.value })}>
                    <option value="">Auto-assign Panel via Gemini</option>
                    {panels.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                  <button
                    onClick={() =>
                      runAction('Add Company', async () => {
                        await api('/api/companies', { method: 'POST', body: JSON.stringify(newCompany) });
                        setNewCompany({ name: '', industry: '', website: '', panel_category: '' });
                        notify('Company added.');
                      })
                    }
                  >
                    Add Company
                  </button>
                </div>
              </div>

              <div className="card">
                <h3>Bulk Import (Name, Website, Industry)</h3>
                <textarea
                  rows={5}
                  placeholder="One per line: Company Name, https://website.com, Industry"
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                />
                <button
                  style={{ marginTop: 8 }}
                  onClick={() =>
                    runAction('Bulk Import', async () => {
                      const list = bulkText
                        .split('\n')
                        .map((l) => l.trim())
                        .filter(Boolean)
                        .map((l) => {
                          const [name, website = '', industry = ''] = l.split(',').map((s) => s.trim());
                          return { name, website, industry };
                        });
                      const res = await api<{ count: number }>('/api/companies/bulk', {
                        method: 'POST',
                        body: JSON.stringify({ companies: list }),
                      });
                      setBulkText('');
                      notify(`Imported ${res.count} companies.`);
                    })
                  }
                >
                  Import List
                </button>
              </div>
            </div>

            <div className="card">
              <table>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Panel</th>
                    <th>Status</th>
                    <th>Contacts</th>
                    <th>Summary</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        <div className="muted">{c.website || 'No website'}</div>
                      </td>
                      <td>{c.panel_category || 'Unassigned'}</td>
                      <td><span className={`badge ${c.research_status}`}>{c.research_status}</span></td>
                      <td>{c.contact_count ?? 0}</td>
                      <td style={{ maxWidth: 280 }}>{c.research_summary || '—'}</td>
                      <td>
                        <div className="row">
                          <button
                            className="sm"
                            onClick={() =>
                              runAction(`Research ${c.name}`, async () => {
                                const r = await api<any>(`/api/companies/${c.id}/research`, { method: 'POST', body: JSON.stringify({}) });
                                notify(r.cached ? `Loaded cached research for ${c.name}` : `Researched ${c.name}`);
                              })
                            }
                          >
                            Research
                          </button>
                          <button
                            className="sm secondary"
                            onClick={() =>
                              runAction(`Analyse ${c.name}`, async () => {
                                await api(`/api/outreach/analyse-company/${c.id}`, { method: 'POST' });
                                notify(`Gemini analysed ${c.name}`);
                              })
                            }
                          >
                            <Sparkles size={13} /> Analyse
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'contacts' && (
          <div>
            <div className="between" style={{ marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>Contacts CRM</h2>
              <div className="row">
                <input placeholder="Search contacts..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <select value={panelFilter} onChange={(e) => setPanelFilter(e.target.value)}>
                  <option value="">All Panels</option>
                  {panels.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <a className="btn secondary" href="/api/contacts/export/csv" download="medtech_outreach_crm.csv">
                  <Download size={14} /> Export CSV
                </a>
                <label className="btn secondary" style={{ cursor: 'pointer' }}>
                  <Upload size={14} /> Import CSV
                  <input
                    type="file"
                    accept=".csv"
                    hidden
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const csv = await file.text();
                      runAction('Import CSV', async () => {
                        const r = await api<{ contactsImported: number }>('/api/contacts/import/csv', {
                          method: 'POST',
                          body: JSON.stringify({ csv }),
                        });
                        notify(`Imported ${r.contactsImported} contacts.`);
                      });
                    }}
                  />
                </label>
                <button
                  className="secondary"
                  onClick={() =>
                    runAction('Sync to Google Sheets', async () => {
                      const r = await api<{ rowsWritten: number }>('/api/contacts/sheets/sync', { method: 'POST' });
                      notify(`Synced ${r.rowsWritten} rows to Google Sheets.`);
                    })
                  }
                >
                  Sync Sheets
                </button>
              </div>
            </div>

            <div className="card">
              <table>
                <thead>
                  <tr>
                    <th>Contact</th>
                    <th>Company & Panel</th>
                    <th>Email & Source</th>
                    <th>Score / Priority</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredContacts.map((ct) => (
                    <tr key={ct.id}>
                      <td>
                        <strong>{ct.contact_name}</strong>
                        <div className="muted">{ct.job_title}</div>
                      </td>
                      <td>
                        {ct.company_name}
                        <div className="muted">{ct.panel_category}</div>
                      </td>
                      <td>
                        {ct.email || 'Unknown'}
                        <div className="muted">{ct.email_verified_status}</div>
                      </td>
                      <td>
                        {ct.gemini_relevance_score}/100{' '}
                        <span className={`badge ${ct.outreach_priority}`}>{ct.outreach_priority}</span>
                      </td>
                      <td>
                        <span className={`badge ${ct.draft_status}`}>{ct.draft_status}</span>
                        {ct.reply_status !== 'none' && (
                          <div style={{ marginTop: 4 }}><span className={`badge ${ct.reply_status}`}>{ct.reply_status}</span></div>
                        )}
                      </td>
                      <td>
                        <div className="row">
                          <button
                            className="sm"
                            onClick={() => {
                              setSelectedContactId(ct.id);
                              setTab('studio');
                            }}
                          >
                            Open in Studio
                          </button>
                          <button
                            className="sm secondary"
                            onClick={() =>
                              runAction('Mark Contacted', async () => {
                                await api(`/api/outreach/mark-contacted/${ct.id}`, { method: 'POST', body: JSON.stringify({}) });
                                notify(`Marked ${ct.contact_name} as contacted.`);
                              })
                            }
                          >
                            Mark Sent
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'studio' && (
          <div>
            <h2 style={{ marginTop: 0 }}>Email Studio & Gmail Drafts</h2>
            <div className="grid-2">
              <div className="card">
                <h3>1. Select Contact & Generate</h3>
                <select
                  style={{ width: '100%', marginBottom: 10 }}
                  value={selectedContactId || ''}
                  onChange={(e) => setSelectedContactId(Number(e.target.value))}
                >
                  <option value="">Select a contact...</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.contact_name} ({c.company_name}) — {c.draft_status}
                    </option>
                  ))}
                </select>

                {selectedContact && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="muted">
                      <strong>Email:</strong> {selectedContact.email || 'Missing'} ({selectedContact.email_verified_status})<br />
                      <strong>Source:</strong> {selectedContact.email_source || 'Unknown'}<br />
                      <strong>Personalisation:</strong> {selectedContact.personalisation_notes || 'Run Gemini Analysis first'}
                    </div>
                    <div className="row">
                      <select
                        value={selectedContact.template_key}
                        onChange={(e) =>
                          runAction('Update Template', async () => {
                            await api(`/api/contacts/${selectedContact.id}`, {
                              method: 'PUT',
                              body: JSON.stringify({ template_key: e.target.value }),
                            });
                          })
                        }
                      >
                        {templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
                      </select>
                      <button
                        onClick={() =>
                          runAction('Generate Email', async () => {
                            await api(`/api/outreach/generate-email/${selectedContact.id}`, {
                              method: 'POST',
                              body: JSON.stringify({ templateKey: selectedContact.template_key }),
                            });
                            notify('Email generated with Gemini.');
                          })
                        }
                      >
                        <Sparkles size={14} /> Generate with Gemini
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {selectedContact && (
                <div className="card">
                  <h3>2. Review, Draft & Approve</h3>
                  <input
                    style={{ width: '100%', marginBottom: 8 }}
                    placeholder="Email Subject"
                    value={selectedContact.email_subject}
                    onChange={(e) =>
                      setContacts(
                        contacts.map((c) => (c.id === selectedContact.id ? { ...c, email_subject: e.target.value } : c))
                      )
                    }
                  />
                  <textarea
                    rows={10}
                    placeholder="Email Body"
                    value={selectedContact.email_body}
                    onChange={(e) =>
                      setContacts(
                        contacts.map((c) => (c.id === selectedContact.id ? { ...c, email_body: e.target.value } : c))
                      )
                    }
                  />
                  <div className="row" style={{ marginTop: 10 }}>
                    <button
                      className="secondary"
                      onClick={() =>
                        runAction('Approve Email', async () => {
                          await api(`/api/outreach/approve/${selectedContact.id}`, {
                            method: 'POST',
                            body: JSON.stringify({
                              email_subject: selectedContact.email_subject,
                              email_body: selectedContact.email_body,
                            }),
                          });
                          notify('Email approved.');
                        })
                      }
                    >
                      <CheckCircle2 size={14} /> Save & Approve
                    </button>
                    <button
                      onClick={() =>
                        runAction('Create Gmail Draft', async () => {
                          await api(`/api/outreach/approve/${selectedContact.id}`, {
                            method: 'POST',
                            body: JSON.stringify({
                              email_subject: selectedContact.email_subject,
                              email_body: selectedContact.email_body,
                            }),
                          });
                          await api(`/api/outreach/draft/${selectedContact.id}`, { method: 'POST', body: JSON.stringify({}) });
                          notify('Real Gmail draft created!');
                        })
                      }
                    >
                      <Mail size={14} /> Create Gmail Draft
                    </button>
                    <button
                      className="danger"
                      disabled={config?.draftOnlyMode}
                      onClick={() => {
                        if (!window.confirm(`Send approved email to ${selectedContact.email}?`)) return;
                        runAction('Send Approved Email', async () => {
                          await api(`/api/outreach/send/${selectedContact.id}`, {
                            method: 'POST',
                            body: JSON.stringify({ explicitApproval: true }),
                          });
                          notify(`Sent email to ${selectedContact.email}!`);
                        });
                      }}
                    >
                      <Send size={14} /> Send Approved
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'replies' && (
          <div>
            <div className="between" style={{ marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>Replies & Follow-Ups</h2>
              <button
                onClick={() =>
                  runAction('Sync Gmail Replies', async () => {
                    const r = await api<{ checked: number; repliesDetected: number }>('/api/replies/sync', { method: 'POST' });
                    notify(`Checked ${r.checked} threads, detected ${r.repliesDetected} replies.`);
                  })
                }
              >
                <RefreshCw size={14} /> Sync Gmail Replies
              </button>
            </div>

            <div className="card">
              <h3>Due Follow-Ups ({followUps.length})</h3>
              {followUps.length === 0 ? (
                <div className="muted">No follow-ups due today.</div>
              ) : (
                <table>
                  <thead>
                    <tr><th>Contact</th><th>Company</th><th>Sent Date</th><th>Follow-Up Date</th><th>Action</th></tr>
                  </thead>
                  <tbody>
                    {followUps.map((f) => (
                      <tr key={f.id}>
                        <td>{f.contact_name}</td>
                        <td>{f.company_name}</td>
                        <td>{f.sent_date}</td>
                        <td>{f.follow_up_date}</td>
                        <td>
                          <button
                            className="sm"
                            onClick={() =>
                              runAction('Generate Follow-up Draft', async () => {
                                await api(`/api/replies/${f.id}/draft-follow-up`, { method: 'POST' });
                                notify(`Created follow-up draft for ${f.contact_name}.`);
                              })
                            }
                          >
                            Draft Follow-Up
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="card">
              <h3>Classified Replies</h3>
              <table>
                <thead>
                  <tr><th>Contact</th><th>Category</th><th>Reply Snippet</th><th>Suggested Response</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {contacts.filter((c) => c.reply_status !== 'none').map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.contact_name}</strong><div className="muted">{c.company_name}</div></td>
                      <td><span className={`badge ${c.reply_status}`}>{c.reply_status}</span></td>
                      <td style={{ maxWidth: 260 }}>{c.reply_snippet}</td>
                      <td style={{ maxWidth: 260 }}>{c.reply_suggested_response || '—'}</td>
                      <td>
                        {c.reply_suggested_response && (
                          <button
                            className="sm"
                            onClick={() =>
                              runAction('Draft Reply', async () => {
                                await api(`/api/replies/${c.id}/draft-reply`, { method: 'POST', body: JSON.stringify({}) });
                                notify('Created reply draft in Gmail.');
                              })
                            }
                          >
                            Draft Reply
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div>
            <div className="between" style={{ marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>Settings & Integration Health</h2>
              <button onClick={loadHealthAndLogs}><RefreshCw size={14} /> Run Live Health Check</button>
            </div>

            {health && (
              <div className="grid-4">
                {(['gemini', 'apify', 'gmail', 'sheets'] as const).map((k) => (
                  <div key={k} className="card">
                    <div className="between">
                      <strong style={{ textTransform: 'uppercase' }}>{k}</strong>
                      <span className={`badge ${health[k].status}`}>{health[k].status}</span>
                    </div>
                    <div className="muted" style={{ marginTop: 8 }}>{health[k].message}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid-2">
              <div className="card">
                <h3>API Credentials & Safety</h3>
                <p className="muted">
                  Note: Your Google AI Pro subscription is separate from Gemini API access. Obtain an API key from Google AI Studio.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <label>Gemini API Key <input type="password" value={settingsForm.geminiApiKey || ''} onChange={(e) => setSettingsForm({ ...settingsForm, geminiApiKey: e.target.value })} style={{ width: '100%' }} /></label>
                  <label>Gemini Model <input value={settingsForm.geminiModel || ''} onChange={(e) => setSettingsForm({ ...settingsForm, geminiModel: e.target.value })} style={{ width: '100%' }} /></label>
                  <label>Apify API Token <input type="password" value={settingsForm.apifyApiToken || ''} onChange={(e) => setSettingsForm({ ...settingsForm, apifyApiToken: e.target.value })} style={{ width: '100%' }} /></label>
                  <label>Google OAuth Client ID <input value={settingsForm.googleClientId || ''} onChange={(e) => setSettingsForm({ ...settingsForm, googleClientId: e.target.value })} style={{ width: '100%' }} /></label>
                  <label>Google OAuth Client Secret <input type="password" value={settingsForm.googleClientSecret || ''} onChange={(e) => setSettingsForm({ ...settingsForm, googleClientSecret: e.target.value })} style={{ width: '100%' }} /></label>
                  <label>Google Sheet ID <input value={settingsForm.googleSheetId || ''} onChange={(e) => setSettingsForm({ ...settingsForm, googleSheetId: e.target.value })} style={{ width: '100%' }} /></label>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={Boolean(settingsForm.draftOnlyMode)}
                      onChange={(e) => setSettingsForm({ ...settingsForm, draftOnlyMode: e.target.checked })}
                    />
                    Draft-Only / Test Mode (prevents sending any emails)
                  </label>
                  <button
                    onClick={() =>
                      runAction('Save Settings', async () => {
                        await api('/api/auth/config', { method: 'PUT', body: JSON.stringify(settingsForm) });
                        await loadHealthAndLogs();
                        notify('Settings saved.');
                      })
                    }
                  >
                    Save Configuration
                  </button>
                </div>
              </div>

              <div className="card">
                <h3>Google OAuth Accounts & Sheets</h3>
                <div className="row" style={{ marginBottom: 12 }}>
                  <button
                    onClick={async () => {
                      try {
                        const { url } = await api<{ url: string }>('/api/auth/google/url');
                        window.open(url, '_blank', 'width=600,height=700');
                      } catch (err) {
                        notify(err instanceof Error ? err.message : 'Could not start OAuth');
                      }
                    }}
                  >
                    Connect Google Account
                  </button>
                  <button
                    className="secondary"
                    onClick={() =>
                      runAction('Create Google Sheet', async () => {
                        const r = await api<{ spreadsheetId: string }>('/api/contacts/sheets/create', {
                          method: 'POST',
                          body: JSON.stringify({}),
                        });
                        notify(`Created Sheet: ${r.spreadsheetId}`);
                      })
                    }
                  >
                    Create CRM Sheet
                  </button>
                </div>

                {(config?.connectedAccounts || []).map((acc: any) => (
                  <div key={acc.email} className="between" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                    <span>{acc.email} {config.defaultSenderAccount === acc.email && <span className="badge connected">Default</span>}</span>
                    <button
                      className="sm danger"
                      onClick={() =>
                        runAction('Disconnect Account', async () => {
                          await api(`/api/auth/google/accounts/${encodeURIComponent(acc.email)}`, { method: 'DELETE' });
                        })
                      }
                    >
                      Disconnect
                    </button>
                  </div>
                ))}

                <h3 style={{ marginTop: 18 }}>Recent Integration Logs</h3>
                <div style={{ maxHeight: 220, overflowY: 'auto', fontSize: 12 }}>
                  {logs.slice(0, 20).map((l) => (
                    <div key={l.id} style={{ padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                      <span className={`badge ${l.level === 'error' ? 'error' : 'researched'}`}>{l.integration}</span>{' '}
                      {l.message}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
