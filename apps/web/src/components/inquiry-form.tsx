'use client';

import { useState, type FormEvent } from 'react';
import type { CreateInquiryInput, InquiryType } from '@propnexa/shared';
import { ApiError, apiRequest } from '@/lib/api-client';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

interface InquiryFormProps {
  inquiryType: InquiryType;
  title?: string;
  description?: string;
  submitLabel?: string;
  requireMessage?: boolean;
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
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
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
      await apiRequest('/public/inquiries', {
        method: 'POST',
        body: payload,
        skipAuth: true,
      });
      setSuccess('Thank you. Your inquiry has been recorded and will be reviewed by our team.');
      setFullName('');
      setCompanyName('');
      setPhone('');
      setEmail('');
      setCityName('');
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
      {success ? <Alert variant="success">{success}</Alert> : null}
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
