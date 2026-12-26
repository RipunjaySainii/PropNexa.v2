import { BRAND } from '@propnexa/shared';
import type { EmailOtpMessage } from './email-sender';

export const DEFAULT_EMAIL_OTP_TTL_MINUTES = 10;

export interface EmailOtpTemplateInput extends Pick<EmailOtpMessage, 'purpose' | 'code' | 'expiresAt'> {
  brandName?: string;
  expiresInMinutes?: number;
}

export interface EmailOtpTemplate {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveExpiryMinutes(input: EmailOtpTemplateInput): number {
  if (
    typeof input.expiresInMinutes === 'number' &&
    Number.isFinite(input.expiresInMinutes) &&
    input.expiresInMinutes > 0
  ) {
    return Math.ceil(input.expiresInMinutes);
  }
  const remainingMs = input.expiresAt.getTime() - Date.now();
  return Math.max(1, Math.ceil(remainingMs / 60_000));
}

function purposeCopy(purpose: EmailOtpMessage['purpose'], brandName: string): {
  subject: string;
  instruction: string;
  summary: string;
} {
  if (purpose === 'SIGNUP') {
    return {
      subject: `Verify your email for ${brandName}`,
      instruction: `Use this code to verify your email address and activate your ${brandName} partner account.`,
      summary: 'Email verification code for partner account activation',
    };
  }
  if (purpose === 'LOGIN') {
    return {
      subject: `Your ${brandName} sign-in code`,
      instruction: `Use this code to sign in to your ${brandName} account.`,
      summary: 'Email sign-in verification code',
    };
  }
  return {
    subject: `Your ${brandName} verification code`,
    instruction: `Use this code to continue with your ${brandName} account.`,
    summary: 'Account verification code',
  };
}

export function buildEmailOtpTemplate(input: EmailOtpTemplateInput): EmailOtpTemplate {
  const brandName = input.brandName?.trim() || BRAND.name;
  const copy = purposeCopy(input.purpose, brandName);
  const expiryMinutes = resolveExpiryMinutes(input);
  const expiresAtIso = input.expiresAt.toISOString();
  const expiryLabel = `${expiryMinutes} minute${expiryMinutes === 1 ? '' : 's'}`;
  const ignoreNotice =
    'If you did not request this code, you can safely ignore this email. Never share this code with anyone.';

  const text = [
    copy.subject,
    '',
    copy.instruction,
    '',
    `Verification code: ${input.code}`,
    `This code expires in ${expiryLabel} (${expiresAtIso}).`,
    '',
    ignoreNotice,
    '',
    `${brandName} | ${BRAND.tagline}`,
    BRAND.domain,
  ].join('\n');

  const safeBrand = escapeHtml(brandName);
  const safeTagline = escapeHtml(BRAND.tagline);
  const safeDomain = escapeHtml(BRAND.domain);
  const safeInstruction = escapeHtml(copy.instruction);
  const safeSummary = escapeHtml(copy.summary);
  const safeCode = escapeHtml(input.code);
  const safeExpiryLabel = escapeHtml(expiryLabel);
  const safeExpiresAt = escapeHtml(expiresAtIso);
  const safeIgnoreNotice = escapeHtml(ignoreNotice);

  const html = [
    '<!doctype html>',
    '<html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
    '<body style="margin:0;padding:24px;background-color:#F5F7FA;color:#10243A;font-family:Arial,Helvetica,sans-serif;">',
    '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:520px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;">',
    '<tr><td style="padding:24px;">',
    `<p style="margin:0 0 8px;font-size:18px;font-weight:700;color:#10243A;">${safeBrand}</p>`,
    `<p style="margin:0 0 20px;font-size:12px;color:#475569;">${safeTagline}</p>`,
    `<h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#10243A;">${escapeHtml(copy.subject)}</h1>`,
    `<p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#10243A;">${safeInstruction}</p>`,
    `<p style="margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#475569;">${safeSummary}</p>`,
    `<p style="margin:0 0 18px;font-size:30px;font-weight:700;letter-spacing:0.18em;color:#10243A;font-variant-numeric:tabular-nums;">${safeCode}</p>`,
    `<p style="margin:0 0 16px;font-size:13px;line-height:1.5;color:#475569;">This code expires in ${safeExpiryLabel} (${safeExpiresAt}).</p>`,
    `<p style="margin:0 0 20px;font-size:13px;line-height:1.5;color:#475569;">${safeIgnoreNotice}</p>`,
    `<hr style="border:0;border-top:1px solid #E2E8F0;margin:0 0 14px;">`,
    `<p style="margin:0;font-size:12px;color:#475569;">${safeBrand} | ${safeTagline} | ${safeDomain}</p>`,
    '</td></tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('');

  return {
    subject: copy.subject,
    text,
    html,
  };
}
