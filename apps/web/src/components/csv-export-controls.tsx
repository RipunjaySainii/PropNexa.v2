'use client';

import { useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { ApiErrorAlert } from '@/components/api-error-alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadApiFile } from '@/lib/api-client';

interface CsvExportControlsProps {
  idPrefix: string;
  title: string;
  description: string;
  endpoint: string;
  fallbackFilenamePrefix: string;
  buttonLabel?: string;
  pdfEndpoint?: string;
  pdfButtonLabel?: string;
}

export function CsvExportControls({
  idPrefix,
  title,
  description,
  endpoint,
  fallbackFilenamePrefix,
  buttonLabel = 'Download CSV',
  pdfEndpoint,
  pdfButtonLabel = 'Download PDF',
}: CsvExportControlsProps) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);
  const [error, setError] = useState<unknown>(null);

  async function runExport(format: 'csv' | 'pdf') {
    const targetEndpoint = format === 'pdf' ? pdfEndpoint : endpoint;
    if (!targetEndpoint) return;
    setError(null);
    if (fromDate && toDate && fromDate > toDate) {
      setError(new Error('"From" date must be on or before "To" date.'));
      return;
    }
    setExporting(format);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const query = params.toString();
      const fallbackFilename = `${fallbackFilenamePrefix}-${
        toDate || fromDate || 'current-quarter'
      }.${format}`;
      await downloadApiFile(`${targetEndpoint}${query ? `?${query}` : ''}`, fallbackFilename);
    } catch (err) {
      setError(err);
    } finally {
      setExporting(null);
    }
  }

  async function handleExport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runExport('csv');
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Download className="h-4 w-4 text-emerald" />
          {title}
        </CardTitle>
        <CardDescription>
          {description} Leave both dates blank to export the current calendar quarter (UTC). Each
          export is rate-limited and recorded in the audit log.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form
          onSubmit={handleExport}
          className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        >
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-from`} className="text-xs">
              From date (optional)
            </Label>
            <Input
              id={`${idPrefix}-from`}
              type="date"
              value={fromDate}
              onChange={(event) => setFromDate(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-to`} className="text-xs">
              To date (optional)
            </Label>
            <Input
              id={`${idPrefix}-to`}
              type="date"
              value={toDate}
              onChange={(event) => setToDate(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" variant="outline" disabled={exporting !== null} className="w-full sm:w-auto">
              <Download className="h-4 w-4" />
              {exporting === 'csv' ? 'Preparing CSV…' : buttonLabel}
            </Button>
            {pdfEndpoint ? (
              <Button
                type="button"
                variant="outline"
                disabled={exporting !== null}
                onClick={() => void runExport('pdf')}
                className="w-full sm:w-auto"
              >
                <Download className="h-4 w-4" />
                {exporting === 'pdf' ? 'Preparing PDF…' : pdfButtonLabel}
              </Button>
            ) : null}
          </div>
        </form>
        {error ? <ApiErrorAlert error={error} /> : null}
      </CardContent>
    </Card>
  );
}
