'use client';

import { useState, type FormEvent } from 'react';
import {
  GRIEVANCE_CATEGORIES,
  type CreateInquiryInput,
  type GrievanceCategory,
  type InquiryCreatedResponse,
  type InquiryType,
} from '@propnexa/shared';
import { ApiError, apiRequest } from '@/lib/api-client';
import { formatDateTime, humanizeEnum } from '@/lib/format';
import { PrivacyPurposeNotice } from '@/components/privacy-purpose-notice';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

interface InquiryFormProps {
  inquiryType: InquiryType;
  title?: string;
  description?: string;
  submitLabel?: string;
  requireMessage?: boolean;
}

interface InquirySuccessNotice {
  message: string;
  ticketCode: string | null;
  slaDueAt: string | null;
}

export function InquiryForm({
  inquiryType,
  title = 'Share your details',
  description = 'Our onboarding team will review your submission and contact you using the details provided.',
  submitLabel = 'Submit inquiry',
  requireMessage = false,
}: InquiryFormProps) {
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [cityName, setCityName] = useState('');
  const [grievanceCategory, setGrievanceCategory] = useState<GrievanceCategory | ''>('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<InquirySuccessNotice | null>(null);

  const isGrievanceForm = inquiryType === 'GENERAL';

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    if (isGrievanceForm && !grievanceCategory) {
      setError('Select the grievance category that best matches your request.');
      return;
    }
    if (requireMessage && message.trim().length < 5) {
      setError('Please describe your request in at least 5 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const payload: CreateInquiryInput = {
        inquiryType,
        fullName: fullName.trim(),
        phone: phone.trim(),
        companyName: companyName.trim() || undefined,
        email: email.trim() || undefined,
        cityName: cityName.trim() || undefined,
        message: message.trim() || undefined,
      };
      if (isGrievanceForm && grievanceCategory) {
        payload.grievanceCategory = grievanceCategory;
      }
      const created = await apiRequest<InquiryCreatedResponse>('/public/inquiries', {
        method: 'POST',
        body: payload,
        skipAuth: true,
      });
      setSuccess(
        created.grievanceTicketCode
          ? {
              message: `Your grievance has been recorded under ${humanizeEnum(created.grievanceCategory)}.`,
              ticketCode: created.grievanceTicketCode,
              slaDueAt: created.grievanceSlaDueAt,
            }
          : {
              message:
                'Thank you. Your inquiry has been recorded and will be reviewed by our team.',
              ticketCode: null,
              slaDueAt: null,
            },
      );
      setFullName('');
      setCompanyName('');
      setPhone('');
      setEmail('');
      setCityName('');
      setGrievanceCategory('');
      setMessage('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(
          err.code === 'RATE_LIMITED'
            ? 'Too many submissions from this number. Please wait a few minutes and try again.'
            : err.message,
        );
      } else {
        setError('Unable to submit your inquiry right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold text-navy">{title}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {error ? <Alert variant="error">{error}</Alert> : null}
      {success ? (
        <Alert variant="success">
          <p>{success.message}</p>
          {success.ticketCode ? (
            <p className="mt-1 text-xs leading-relaxed">
              Ticket reference{' '}
              <span className="font-mono font-semibold tabular-nums">{success.ticketCode}</span>
              {success.slaDueAt ? (
                <>
                  {' '}
                  · target response by{' '}
                  <span className="font-medium tabular-nums">
                    {formatDateTime(success.slaDueAt)}
                  </span>
                </>
              ) : null}
            </p>
          ) : null}
        </Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`fullName-${inquiryType}`}>Full name</Label>
          <Input
            id={`fullName-${inquiryType}`}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            required
            minLength={2}
            maxLength={160}
            autoComplete="name"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`phone-${inquiryType}`}>Phone number</Label>
          <Input
            id={`phone-${inquiryType}`}
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            required
            placeholder="+91 98765 43210 or 9876543210"
            autoComplete="tel"
          />
          <PrivacyPurposeNotice purpose="We use these contact details only to review and respond to your inquiry or grievance." />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`companyName-${inquiryType}`}>Company / firm (optional)</Label>
          <Input
            id={`companyName-${inquiryType}`}
            value={companyName}
            onChange={(event) => setCompanyName(event.target.value)}
            maxLength={200}
            autoComplete="organization"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`email-${inquiryType}`}>Email (optional)</Label>
          <Input
            id={`email-${inquiryType}`}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            maxLength={320}
            autoComplete="email"
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`cityName-${inquiryType}`}>Primary city (optional)</Label>
          <Input
            id={`cityName-${inquiryType}`}
            value={cityName}
            onChange={(event) => setCityName(event.target.value)}
            maxLength={100}
          />
        </div>
        {isGrievanceForm ? (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`grievanceCategory-${inquiryType}`}>Grievance category</Label>
            <Select
              id={`grievanceCategory-${inquiryType}`}
              value={grievanceCategory}
              onChange={(event) =>
                setGrievanceCategory(event.target.value as GrievanceCategory | '')
              }
              required
            >
              <option value="" disabled>
                Select the category that best matches
              </option>
              {GRIEVANCE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {humanizeEnum(category)}
                </option>
              ))}
            </Select>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Structured grievances receive a ticket reference and a 7-day response target.
            </p>
          </div>
        ) : null}
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`message-${inquiryType}`}>
            {requireMessage ? 'How can we help?' : 'Message (optional)'}
          </Label>
          <Textarea
            id={`message-${inquiryType}`}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            maxLength={4000}
            required={requireMessage}
            placeholder="Tell us about your business, coverage areas or questions."
          />
        </div>
      </div>
      <Button type="submit" disabled={submitting} variant="accent">
        {submitting ? 'Submitting…' : submitLabel}
      </Button>
    </form>
  );
}
