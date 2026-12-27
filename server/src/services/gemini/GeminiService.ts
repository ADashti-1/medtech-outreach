import type { AuthManager } from '../../auth/AuthManager.js';
import type { EmailTemplateRecord } from '../../data/defaultTemplates.js';
import type { CompanyRecord, ContactRecord, OutreachDatabase } from '../../db/database.js';
import { withRetry } from '../research/retry.js';

export interface GeminiCompanyAnalysis {
  companySummary: string;
  relevantProductsAndTech: string;
  summitFitReason: string;
  recommendedPanel: string;
  recommendedContactName: string;
  selectionReason: string;
  contacts: Array<{
    contactName: string;
    isRecommended: boolean;
    selectionReason: string;
    publicAchievements: string;
    suggestedOutreachAngle: string;
    personalisationPoints: string;
    relevanceScore: number;
    confidenceScore: number;
    outreachPriority: 'High' | 'Medium' | 'Low';
  }>;
}

export interface GeneratedEmail {
  subject: string;
  body: string;
}

export interface ReplyClassification {
  category:
    | 'interested'
    | 'declined'
    | 'more_info'
    | 'redirected'
    | 'out_of_office'
    | 'unclear';
  summary: string;
  suggestedResponse: string;
}

export class GeminiService {
  private readonly authManager: AuthManager;
  private readonly db: OutreachDatabase;

  constructor(authManager: AuthManager, db: OutreachDatabase) {
    this.authManager = authManager;
    this.db = db;
  }

  private async generateJson<T>(prompt: string): Promise<T> {
    const ai = this.authManager.getGeminiClient();
    const model = this.authManager.getConfig().geminiModel || 'gemini-2.5-flash';

    const response = await withRetry(() =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      })
    );

    const text = response.text?.trim() || '{}';
    try {
      return JSON.parse(text) as T;
    } catch {
      const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      return JSON.parse(cleaned) as T;
    }
  }

  async analyseCompanyAndContacts(companyId: number): Promise<{
    company: CompanyRecord;
    analysis: GeminiCompanyAnalysis;
  }> {
    const company = this.db.getCompany(companyId);
    if (!company) throw new Error(`Company ${companyId} not found.`);

    const contacts = this.db.listContacts({ companyId });
    const config = this.authManager.getConfig();
    const panels = config.summitConfig.panels;

    const prompt = `You are an evidence-based MedTech Summit outreach analyst.
Analyse the target company and its discovered contacts for the "${config.summitConfig.name}" at "${config.summitConfig.university}".

CRITICAL RULES:
- Use ONLY the provided evidence.
- NEVER invent professional relationships, company achievements, product capabilities, personal achievements, email addresses, or previous conversations.
- If information cannot be verified from the provided evidence, explicitly write "Unknown".

Company: ${company.name}
Industry: ${company.industry || 'Unknown'}
Website: ${company.website || 'Unknown'}
Current Panel: ${company.panel_category || 'Unassigned'}

Available Panels (pick EXACTLY one):
${panels.map((p, i) => `${i + 1}. ${p}`).join('\n')}

Research Evidence:
${company.raw_research_json ? company.raw_research_json.slice(0, 12000) : 'No website crawl data available yet.'}

Discovered Contacts:
${
  contacts.length > 0
    ? contacts
        .map(
          (c) =>
            `- Name: ${c.contact_name} | Title: ${c.job_title} | Email: ${c.email || 'Unknown'} | Source: ${c.email_source || 'Unknown'} | Profile: ${c.profile_url || 'Unknown'}`
        )
        .join('\n')
    : 'No contacts discovered yet.'
}

Return JSON with this exact schema:
{
  "companySummary": "concise evidence-based summary",
  "relevantProductsAndTech": "verified products/technologies or Unknown",
  "summitFitReason": "why they fit the MedTech Summit",
  "recommendedPanel": "exact string from Available Panels",
  "recommendedContactName": "best contact name or Unknown",
  "selectionReason": "why that person is relevant",
  "contacts": [
    {
      "contactName": "exact contact_name from input",
      "isRecommended": true,
      "selectionReason": "why they should be approached",
      "publicAchievements": "only verified public work, else Unknown",
      "suggestedOutreachAngle": "specific angle for this person",
      "personalisationPoints": "bullet points of verified facts to reference",
      "relevanceScore": 0,
      "confidenceScore": 0,
      "outreachPriority": "High"
    }
  ]
}`;

    const analysis = await this.generateJson<GeminiCompanyAnalysis>(prompt);

    const validPanel = panels.includes(analysis.recommendedPanel)
      ? analysis.recommendedPanel
      : company.panel_category || panels[0];

    const updatedCompany = this.db.updateCompany(company.id, {
      research_status: 'analysed',
      research_summary: analysis.companySummary || company.research_summary,
      products_tech: analysis.relevantProductsAndTech || '',
      summit_fit: analysis.summitFitReason || '',
      panel_category: validPanel,
    })!;

    for (const ca of analysis.contacts || []) {
      const match = contacts.find(
        (c) => c.contact_name.toLowerCase() === ca.contactName.toLowerCase()
      );
      if (match) {
        this.db.updateContact(match.id, {
          public_achievements: ca.publicAchievements || 'Unknown',
          suggested_angle: ca.suggestedOutreachAngle || '',
          personalisation_notes: ca.personalisationPoints || '',
          gemini_relevance_score: Math.max(0, Math.min(100, Number(ca.relevanceScore) || 0)),
          contact_confidence: String(ca.confidenceScore ?? match.contact_confidence),
          outreach_priority: (['High', 'Medium', 'Low'].includes(ca.outreachPriority)
            ? ca.outreachPriority
            : 'Medium') as 'High' | 'Medium' | 'Low',
        });
      }
    }

    this.db.log('gemini', 'info', 'analyse_company', `Analysed ${company.name} (${contacts.length} contacts).`);
    return { company: updatedCompany, analysis };
  }

  async generateOutreachEmail(
    contactId: number,
    options: { templateKey?: string; tone?: string } = {}
  ): Promise<ContactRecord> {
    const contact = this.db.getContact(contactId);
    if (!contact) throw new Error(`Contact ${contactId} not found.`);
    const company = this.db.getCompany(contact.company_id)!;
    const config = this.authManager.getConfig();
    const templateKey = options.templateKey || contact.template_key || 'founder_ceo';
    const tone = options.tone || contact.email_tone || 'professional';
    const template: EmailTemplateRecord | undefined = this.db.getTemplate(templateKey);

    const prompt = `Write a concise, genuine outreach email for the ${config.summitConfig.name}.

STRICT RULES:
- Sound like real human correspondence: concise, professional, approachable.
- Explain the MedTech Summit (${config.summitConfig.university}, ${config.summitConfig.date}, ${config.summitConfig.location}).
- Clearly explain why the recipient is relevant and make the invitation clear.
- Avoid generic AI-generated clichés ("I hope this email finds you well", "revolutionising", "thrilled to reach out").
- Avoid excessive flattery.
- NEVER pretend we have met or previously communicated.
- Use ONLY verified facts below.

Tone: ${tone}
Sender: ${config.summitConfig.senderName} (${config.summitConfig.senderRole})
Recipient: ${contact.contact_name} (${contact.job_title}) at ${company.name}
Panel: ${company.panel_category || config.summitConfig.panels[0]}
Company Summary: ${company.research_summary || 'Unknown'}
Products/Tech: ${company.products_tech || 'Unknown'}
Personalisation Notes: ${contact.personalisation_notes || 'Unknown'}
Suggested Angle: ${contact.suggested_angle || 'Panel speaker / participant invitation'}

Base Template (${template?.name || templateKey}):
Subject: ${template?.subject_template || 'Invitation: {{summit_name}}'}
Body:
${template?.body_template || ''}

Return JSON: { "subject": "...", "body": "..." }`;

    const generated = await this.generateJson<GeneratedEmail>(prompt);
    const updated = this.db.updateContact(contact.id, {
      email_subject: generated.subject,
      email_body: generated.body,
      template_key: templateKey,
      email_tone: tone,
      draft_status: 'generated',
    })!;

    this.db.log('gemini', 'info', 'generate_email', `Generated email for ${contact.contact_name}.`);
    return updated;
  }

  async classifyReply(
    contact: ContactRecord,
    replyText: string
  ): Promise<ReplyClassification> {
    const prompt = `Classify this email reply to our University MedTech Summit outreach and draft a brief, helpful suggested response (for human review, never auto-sent).

Contact: ${contact.contact_name} (${contact.job_title} at ${contact.company_name})
Original Subject: ${contact.email_subject}

Reply Text:
${replyText.slice(0, 4000)}

Categories (pick EXACTLY one):
- interested
- declined
- more_info
- redirected
- out_of_office
- unclear

Return JSON:
{
  "category": "interested|declined|more_info|redirected|out_of_office|unclear",
  "summary": "1-sentence summary of their reply",
  "suggestedResponse": "concise polite reply draft, or empty string if declined/out_of_office"
}`;

    return this.generateJson<ReplyClassification>(prompt);
  }

  async generateFollowUpEmail(contact: ContactRecord): Promise<GeneratedEmail> {
    const config = this.authManager.getConfig();
    const prompt = `Write a brief, polite follow-up email for an unanswered MedTech Summit invitation.

Rules:
- Reference the previous email sent on ${contact.sent_date || 'recently'} with subject "${contact.email_subject}".
- Keep it under 90 words, respectful, no guilt-tripping.
- Sender: ${config.summitConfig.senderName} (${config.summitConfig.senderRole}).
- Recipient: ${contact.contact_name} (${contact.job_title} at ${contact.company_name}).

Return JSON: { "subject": "...", "body": "..." }`;

    return this.generateJson<GeneratedEmail>(prompt);
  }
}
