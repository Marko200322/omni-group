import { NextResponse } from 'next/server';
import { notifyContactSlack } from '@/lib/contact-slack-notify';
import { notifyContactTelegram } from '@/lib/contact-telegram-notify';
import { pushContactToCrm } from '@/lib/contact-crm-ingress';
import { contactDeliveredByAnyChannel } from '@/lib/contact-delivery';
import {
  CONTACT_MESSAGE_MAX_LEN,
  CONTACT_MESSAGE_MIN_LEN,
  contactBudgetLabel,
  contactIntakeLines,
  contactTimelineLabel,
  isValidContactEmail,
  parseContactBudget,
  parseContactConsent,
  parseContactMessage,
  parseContactName,
  parseContactTimeline,
} from '@/lib/contact-intake';

function slugParam(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-z0-9_-]{1,64}$/.test(value) ? value : undefined;
}

/** Accepts contact form JSON; optional Resend when RESEND_API_KEY is set (server-only). */
export async function POST(req: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }
  const emailRaw = typeof body.email === 'string' ? body.email : '';
  const name = parseContactName(body.name);
  const company = typeof body.company === 'string' ? body.company.trim() : '';
  const service = slugParam(body.service);
  const category = slugParam(body.category);
  const vertical = slugParam(body.vertical);
  const topic = slugParam(body.topic);
  const budget = parseContactBudget(body.budget);
  const timeline = parseContactTimeline(body.timeline);
  if (!name || !emailRaw.trim()) {
    return NextResponse.json({ ok: false, error: 'name_and_email_required' }, { status: 400 });
  }
  if (!isValidContactEmail(emailRaw)) {
    return NextResponse.json({ ok: false, error: 'invalid_email' }, { status: 400 });
  }
  const email = emailRaw.trim();
  if (!parseContactConsent(body.consent)) {
    return NextResponse.json({ ok: false, error: 'consent_required' }, { status: 400 });
  }
  if (body.budget !== undefined && body.budget !== null && body.budget !== '' && !budget) {
    return NextResponse.json({ ok: false, error: 'budget_invalid' }, { status: 400 });
  }
  if (body.timeline !== undefined && body.timeline !== null && body.timeline !== '' && !timeline) {
    return NextResponse.json({ ok: false, error: 'timeline_invalid' }, { status: 400 });
  }

  const parsedMessage = parseContactMessage(body.message);
  if (!parsedMessage.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: parsedMessage.error,
        minLength: CONTACT_MESSAGE_MIN_LEN,
        maxLength: CONTACT_MESSAGE_MAX_LEN,
      },
      { status: 400 },
    );
  }
  const messageText = parsedMessage.message;

  const attribution =
    body.attribution && typeof body.attribution === 'object' && !Array.isArray(body.attribution)
      ? (body.attribution as Record<string, string>)
      : undefined;

  const crm = await pushContactToCrm({
    name,
    email,
    company: company || undefined,
    message: messageText,
    service,
    category,
    vertical,
    topic,
    budget: budget ? contactBudgetLabel(budget) : undefined,
    timeline: timeline ? contactTimelineLabel(timeline) : undefined,
    attribution,
  });

  const slack = await notifyContactSlack({
    name,
    email,
    company: company || undefined,
    message: messageText,
    service,
    category,
    vertical,
    topic,
    budget: budget ? contactBudgetLabel(budget) : undefined,
    timeline: timeline ? contactTimelineLabel(timeline) : undefined,
  });

  const telegram = await notifyContactTelegram({
    name,
    email,
    company: company || undefined,
    message: messageText,
    service,
    category,
    vertical,
    topic,
    budget: budget ? contactBudgetLabel(budget) : undefined,
    timeline: timeline ? contactTimelineLabel(timeline) : undefined,
  });

  const apiKey = process.env.RESEND_API_KEY?.trim();
  const isProd = process.env.NODE_ENV === 'production';
  const hasAlternateDelivery = contactDeliveredByAnyChannel([crm, slack, telegram]);

  if (!apiKey) {
    if (isProd && !hasAlternateDelivery) {
      return NextResponse.json(
        { ok: false, error: 'contact_delivery_unconfigured' },
        { status: 503 },
      );
    }
    return NextResponse.json({
      ok: true,
      message: 'queued_local_stub',
      crm: crm.skipped ? 'skipped' : crm.ok ? 'ok' : 'failed',
      slack: slack.skipped ? 'skipped' : slack.ok ? 'ok' : 'failed',
      telegram: telegram.skipped ? 'skipped' : telegram.ok ? 'ok' : 'failed',
    });
  }

  const from = process.env.CONTACT_EMAIL_FROM;
  const to = process.env.CONTACT_EMAIL_TO;
  if (!from || !to) {
    return NextResponse.json({ ok: false, error: 'contact_email_env_incomplete' }, { status: 500 });
  }

  const subject = topic
    ? `Contact: ${name} — ${topic}`
    : service
      ? `Contact: ${name} — ${service}`
      : `Contact: ${name} <${email}>`;
  const companyLine = company ? `Company: ${company}` : '';
  const serviceLine = service ? `Service: ${service}` : '';
  const topicLine = topic ? `Topic: ${topic}` : '';
  const categoryLine = category ? `Category: ${category}` : '';
  const verticalLine = vertical ? `Vertical: ${vertical}` : '';
  const intakeLines = contactIntakeLines({ budget, timeline });
  const text = [
    `Name: ${name}`,
    `Email: ${email}`,
    companyLine,
    serviceLine,
    topicLine,
    categoryLine,
    verticalLine,
    ...intakeLines,
    '',
    'Message:',
    messageText,
  ]
    .filter(Boolean)
    .join('\n');
  const companyHtml = company
    ? `<p><strong>Company:</strong> ${escapeHtml(company)}</p>`
    : '';
  const serviceHtml = service ? `<p><strong>Service:</strong> ${escapeHtml(service)}</p>` : '';
  const topicHtml = topic ? `<p><strong>Topic:</strong> ${escapeHtml(topic)}</p>` : '';
  const categoryHtml = category ? `<p><strong>Category:</strong> ${escapeHtml(category)}</p>` : '';
  const verticalHtml = vertical ? `<p><strong>Vertical:</strong> ${escapeHtml(vertical)}</p>` : '';
  const intakeHtml = intakeLines
    .map((line) => {
      const [label, value] = line.split(': ');
      return `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value ?? '')}</p>`;
    })
    .join('');
  const html = `<p><strong>Name:</strong> ${escapeHtml(name)}</p><p><strong>Email:</strong> ${escapeHtml(email)}</p>${companyHtml}${serviceHtml}${topicHtml}${categoryHtml}${verticalHtml}${intakeHtml}<p><strong>Message:</strong></p><pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(messageText)}</pre>`;

  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text,
        html,
      }),
    });
  } catch {
    if (crm.ok) {
      return NextResponse.json({
        ok: true,
        message: 'crm_ok_email_failed',
        error: 'email_send_failed',
        crm: 'ok',
        slack: slack.skipped ? 'skipped' : slack.ok ? 'ok' : 'failed',
      });
    }
    return NextResponse.json({ ok: false, error: 'email_send_failed' }, { status: 502 });
  }

  if (!res.ok) {
    if (crm.ok) {
      return NextResponse.json({
        ok: true,
        message: 'crm_ok_email_failed',
        error: 'email_provider_error',
        crm: 'ok',
        slack: slack.skipped ? 'skipped' : slack.ok ? 'ok' : 'failed',
      });
    }
    return NextResponse.json(
      {
        ok: false,
        error: 'email_provider_error',
        crm: crm.skipped ? 'skipped' : crm.ok ? 'ok' : 'failed',
        slack: slack.skipped ? 'skipped' : slack.ok ? 'ok' : 'failed',
        telegram: telegram.skipped ? 'skipped' : telegram.ok ? 'ok' : 'failed',
      },
      { status: 502 },
    );
  }

  let providerId: string | undefined;
  try {
    const sent = (await res.json()) as { id?: string };
    providerId = typeof sent.id === 'string' ? sent.id : undefined;
  } catch {
    providerId = undefined;
  }

  return NextResponse.json({
    ok: true,
    message: 'sent_via_resend',
    id: providerId,
    crm: crm.skipped ? 'skipped' : crm.ok ? 'ok' : 'failed',
    slack: slack.skipped ? 'skipped' : slack.ok ? 'ok' : 'failed',
    telegram: telegram.skipped ? 'skipped' : telegram.ok ? 'ok' : 'failed',
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
