import { useCallback, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { SetupStepper, type SetupStepperStep } from '@/components/ui/SetupStepper';
import { Tooltip } from '@/components/ui/Tooltip';
import { useBulkCreateVendorsMutation } from '@/features/vendors/hooks/useVendors';
import type {
  VendorBulkImportResponse,
  VendorCreatePayload,
} from '@/features/vendors/types/vendor.types';
import { vendorsApi } from '@/lib/api/vendors.api';
import { toast } from '@/store/toast.store';

interface VendorImportRow {
  rowKey: string;
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  website: string;
  address: string;
  city: string;
  state: string;
  country: string;
  postal_code: string;
}

interface VendorImportWizardProps {
  onImported: () => void;
  onExit: () => void;
}

const STEPS: SetupStepperStep[] = [
  { id: 'upload', label: 'Select & Upload', description: 'Upload CSV or Excel file' },
  { id: 'review', label: 'Review & Create', description: 'Verify and edit extracted rows' },
];

const HEADER_ALIASES: Record<string, keyof Omit<VendorImportRow, 'rowKey'>> = {
  vendor_name: 'name',
  'vendor name': 'name',
  name: 'name',
  contact_person: 'contact_person',
  'contact person': 'contact_person',
  contact: 'contact_person',
  email: 'email',
  phone: 'phone',
  phone_number: 'phone',
  website: 'website',
  address: 'address',
  city: 'city',
  state: 'state',
  country: 'country',
  postal_code: 'postal_code',
  'postal code': 'postal_code',
  zip: 'postal_code',
  zip_code: 'postal_code',
};

function validateRow(row: VendorImportRow, allRows: VendorImportRow[] = []): string[] {
  const errs: string[] = [];
  if (!row.name.trim()) errs.push('Vendor Name is required');
  if (!row.contact_person.trim()) errs.push('Contact Person is required');
  if (!row.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email.trim())) {
    errs.push('Valid Email is required');
  }
  if (!row.phone.trim()) errs.push('Phone is required');
  if (!row.address.trim()) errs.push('Address is required');
  if (!row.city.trim()) errs.push('City is required');
  if (!row.state.trim()) errs.push('State is required');

  const emailKey = row.email.trim().toLowerCase();
  const phoneKey = row.phone.trim();
  if (
    emailKey &&
    allRows.some(
      (other) => other.rowKey !== row.rowKey && other.email.trim().toLowerCase() === emailKey,
    )
  ) {
    errs.push('Duplicate email in upload');
  }
  if (
    phoneKey &&
    allRows.some((other) => other.rowKey !== row.rowKey && other.phone.trim() === phoneKey)
  ) {
    errs.push('Duplicate phone number in upload');
  }
  return errs;
}

export function VendorImportWizard({ onImported, onExit }: VendorImportWizardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<'upload' | 'review'>('upload');
  const [rows, setRows] = useState<VendorImportRow[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<VendorBulkImportResponse | null>(null);

  const bulkCreateMutation = useBulkCreateVendorsMutation();

  const handleDownloadTemplate = async () => {
    try {
      const blob = await vendorsApi.downloadImportTemplate();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'vendor_import_template.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Failed to download template.');
    }
  };

  const parseFile = useCallback(async (file: File) => {
    setParseError(null);
    setCommitResult(null);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) {
        setParseError('The uploaded workbook has no sheets.');
        return;
      }
      const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(
        workbook.Sheets[firstSheet],
        { defval: '' }
      );
      if (rawJson.length === 0) {
        setParseError('The uploaded file contains no vendor rows.');
        return;
      }

      const mapped: VendorImportRow[] = rawJson.map((raw, idx) => {
        const entry: VendorImportRow = {
          rowKey: `row-${Date.now()}-${idx}`,
          name: '',
          contact_person: '',
          email: '',
          phone: '',
          website: '',
          address: '',
          city: '',
          state: '',
          country: '',
          postal_code: '',
        };
        for (const [key, val] of Object.entries(raw)) {
          const canonical = HEADER_ALIASES[key.trim().toLowerCase()];
          if (canonical) {
            entry[canonical] = val === null || val === undefined ? '' : String(val).trim();
          }
        }
        return entry;
      });

      setRows(mapped);
      setStep('review');
    } catch {
      setParseError('Unable to parse the selected file. Please upload a valid CSV or XLSX file.');
    }
  }, []);

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        rowKey: `row-${Date.now()}-${prev.length}`,
        name: '',
        contact_person: '',
        email: '',
        phone: '',
        website: '',
        address: '',
        city: '',
        state: '',
        country: '',
        postal_code: '',
      },
    ]);
  };

  const handleDeleteRow = (rowKey: string) => {
    setRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
  };

  const handleFieldChange = (
    rowKey: string,
    field: keyof Omit<VendorImportRow, 'rowKey'>,
    value: string
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.rowKey === rowKey ? { ...r, [field]: value } : r))
    );
  };

  const invalidCount = rows.filter((r) => validateRow(r, rows).length > 0).length;

  const filteredRows = rows.filter((r) => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      r.name.toLowerCase().includes(q) ||
      r.contact_person.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      r.city.toLowerCase().includes(q)
    );
  });

  const handleCommit = async () => {
    if (rows.length === 0 || invalidCount > 0) return;
    const payload: VendorCreatePayload[] = rows.map((r) => ({
      name: r.name.trim(),
      contact_person: r.contact_person.trim(),
      email: r.email.trim(),
      phone: r.phone.trim(),
      website: r.website.trim() || null,
      address: r.address.trim(),
      city: r.city.trim(),
      state: r.state.trim(),
      country: r.country.trim() || '',
      postal_code: r.postal_code.trim() || '',
    }));
    try {
      const res = await bulkCreateMutation.mutateAsync(payload);
      setCommitResult(res);
      if (res.created_count > 0) {
        onImported();
      }
      if (res.failed_count === 0) {
        onExit();
      }
    } catch {
      toast.error('Bulk vendor import failed.');
    }
  };

  return (
    <div className="space-y-6">
      <SetupStepper
        steps={STEPS}
        currentStep={step === 'upload' ? 1 : 2}
      />

      {parseError && (
        <Alert type="error" title="Upload Error">
          {parseError}
        </Alert>
      )}

      {commitResult && commitResult.failed_count > 0 && (
        <Alert type="warning" title="Partial Import Completed">
          Created {commitResult.created_count} vendor(s); {commitResult.failed_count} row(s) failed:
          <ul className="mt-1 list-disc pl-4 text-xs">
            {commitResult.errors.map((e, i) => (
              <li key={i}>
                Row {e.row} ({e.name || 'Unnamed'}): {e.error}
              </li>
            ))}
          </ul>
        </Alert>
      )}

      {step === 'upload' && (
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Upload Vendor Spreadsheet
              </h3>
              <p className="text-xs text-muted-foreground">
                Supported formats: CSV (.csv) or Excel (.xlsx). Download the template for exact column headers.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={() => void handleDownloadTemplate()}
            >
              Download Template
            </Button>
          </div>

          <div
            onClick={() => fileInputRef.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/20 px-6 py-12 text-center transition-colors hover:border-primary/50 hover:bg-muted/40"
          >
            <Upload className="h-10 w-10 text-primary mb-3" />
            <p className="text-sm font-semibold text-foreground">
              Click to choose a CSV or XLSX file
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Columns: vendor_name, contact_person, email, phone, website, address, city, state, country, postal_code
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void parseFile(file);
                e.target.value = '';
              }}
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <Button type="button" variant="outline" onClick={onExit}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setRows([]);
                handleAddRow();
                setStep('review');
              }}
            >
              Or enter rows manually
            </Button>
          </div>
        </div>
      )}

      {step === 'review' && (
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search extracted rows..."
                className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={handleAddRow}
              >
                Add Row
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStep('upload')}
              >
                Re-upload File
              </Button>
            </div>
          </div>

          <div className="max-h-[460px] overflow-auto">
            <table className="w-full min-w-[1100px] text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-border bg-muted/95 backdrop-blur-sm text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5 w-10">#</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Vendor Name *</th>
                  <th className="px-3 py-2.5">Contact Person *</th>
                  <th className="px-3 py-2.5">Email *</th>
                  <th className="px-3 py-2.5">Phone *</th>
                  <th className="px-3 py-2.5">Website</th>
                  <th className="px-3 py-2.5">Address *</th>
                  <th className="px-3 py-2.5">City *</th>
                  <th className="px-3 py-2.5">State *</th>
                  <th className="px-3 py-2.5">Country</th>
                  <th className="px-3 py-2.5">Postal Code</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredRows.map((row, idx) => {
                  const rowErrs = validateRow(row, rows);
                  const isValid = rowErrs.length === 0;
                  return (
                    <tr key={row.rowKey} className="hover:bg-muted/20">
                      <td className="px-3 py-2 font-mono text-muted-foreground">{idx + 1}</td>
                      <td className="px-3 py-2">
                        {isValid ? (
                          <Tooltip title="Ready to import">
                            <CheckCircle2 className="h-4 w-4 text-success" />
                          </Tooltip>
                        ) : (
                          <Tooltip title={rowErrs.join(', ')}>
                            <AlertCircle className="h-4 w-4 text-destructive" />
                          </Tooltip>
                        )}
                      </td>
                      {(
                        [
                          'name',
                          'contact_person',
                          'email',
                          'phone',
                          'website',
                          'address',
                          'city',
                          'state',
                          'country',
                          'postal_code',
                        ] as const
                      ).map((field) => (
                        <td key={field} className="px-2 py-1.5">
                          <input
                            type="text"
                            value={row[field]}
                            onChange={(e) => handleFieldChange(row.rowKey, field, e.target.value)}
                            className="h-8 w-full min-w-[110px] rounded border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right">
                        <Tooltip title="Delete row">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.rowKey)}
                            aria-label="Delete row"
                            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4">
            <p className="text-xs text-muted-foreground">
              Total rows: <span className="font-semibold text-foreground">{rows.length}</span>
              {invalidCount > 0 && (
                <span className="ml-2 text-destructive font-medium">
                  ({invalidCount} row{invalidCount === 1 ? '' : 's'} with missing/invalid fields)
                </span>
              )}
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={onExit}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={rows.length === 0 || invalidCount > 0}
                isLoading={bulkCreateMutation.isPending}
                onClick={() => void handleCommit()}
              >
                Import {rows.length} Vendor{rows.length === 1 ? '' : 's'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
