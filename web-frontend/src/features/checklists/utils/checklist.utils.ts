/**
 * Pure formatting, permission constants, validation helpers, and CSV download helpers for Checklists.
 */
import axios from 'axios';

import type { CheckpointResponseType } from '@/features/checklists/types/checklist.types';

export const CHECKLIST_PERMISSIONS = {
  VIEW: 'checklists.templates.view',
  CREATE: 'checklists.templates.create',
  UPDATE_DRAFT: 'checklists.templates.update_draft',
  PUBLISH: 'checklists.templates.publish',
  RETIRE: 'checklists.templates.retire',
} as const;

export const RESPONSE_TYPE_OPTIONS: ReadonlyArray<{
  value: CheckpointResponseType;
  label: string;
}> = [
  { value: 'BOOLEAN', label: 'Yes/No' },
  { value: 'NUMERIC', label: 'Number' },
  { value: 'TEXT', label: 'Text' },
];

export const RESPONSE_TYPE_LABELS: Record<CheckpointResponseType, string> = {
  BOOLEAN: 'Yes/No',
  NUMERIC: 'Number',
  TEXT: 'Text',
};

const BOOLEAN_VALID_VALUES = new Set(['yes', 'no', 'true', 'false']);
const NUMERIC_COMPARISON_RE = /^(>=|<=|>|<|=)\s*([+-]?\d+(?:\.\d+)?)$/;
const NUMERIC_RANGE_RE = /^([+-]?\d+(?:\.\d+)?)\s*(?:-|to|–)\s*([+-]?\d+(?:\.\d+)?)$/i;

export function validateExpectedValueForType(
  responseType: CheckpointResponseType,
  expectedValue?: string | null
): string | null {
  const cleaned = expectedValue?.trim() ?? '';
  if (!cleaned) return null;

  if (responseType === 'BOOLEAN') {
    if (!BOOLEAN_VALID_VALUES.has(cleaned.toLowerCase())) {
      return 'Expected value for Yes/No must be Yes, No, True, or False.';
    }
    return null;
  }

  if (responseType === 'NUMERIC') {
    if (NUMERIC_COMPARISON_RE.test(cleaned) || NUMERIC_RANGE_RE.test(cleaned)) {
      return null;
    }
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) {
      return 'Expected value for Number must be numeric (e.g. 7.5, >= 2.0, or 60 - 80).';
    }
    return null;
  }

  if (cleaned.length > 120) {
    return 'Expected value must be 120 characters or fewer.';
  }
  return null;
}

export function extractChecklistApiError(
  error: unknown,
  fallback = 'An unexpected error occurred.'
): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { message?: unknown; detail?: unknown; error?: unknown }
      | undefined;

    if (typeof data?.message === 'string' && data.message.trim().length > 0) {
      return data.message;
    }
    if (typeof data?.detail === 'string' && data.detail.trim().length > 0) {
      return data.detail;
    }
    if (
      data?.detail &&
      typeof data.detail === 'object' &&
      !Array.isArray(data.detail) &&
      Array.isArray((data.detail as { errors?: unknown }).errors)
    ) {
      const errs = (data.detail as { errors: string[] }).errors;
      if (errs.length > 0) return errs.join(' ');
    }
    if (Array.isArray(data?.detail) && data.detail.length > 0) {
      const first = data.detail[0] as { msg?: string; loc?: Array<string | number> };
      if (typeof first?.msg === 'string') {
        const field =
          first.loc && first.loc.length > 0 ? `${first.loc[first.loc.length - 1]}: ` : '';
        return `${field}${first.msg}`;
      }
    }
    if (error.response?.status === 403) {
      return 'You do not have permission to perform this action.';
    }
    if (error.response?.status === 404) {
      return 'The requested checklist was not found.';
    }
    if (error.response?.status === 409) {
      return 'This action conflicts with the current checklist or version state.';
    }
    if (error.message) {
      return error.message;
    }
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

export function getApiErrorStatus(error: unknown): number | undefined {
  if (axios.isAxiosError(error)) {
    return error.response?.status;
  }
  return undefined;
}

export function formatChecklistTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function shouldRetryChecklistQuery(failureCount: number, error: unknown): boolean {
  const status = getApiErrorStatus(error);
  if (status && [400, 401, 403, 404, 409, 422].includes(status)) {
    return false;
  }
  return failureCount < 1;
}

export function triggerCsvDownload(blob: Blob, filename = 'checklists-export.csv'): void {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.URL.revokeObjectURL(url);
}
