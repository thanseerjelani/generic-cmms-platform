/**
 * Pure utilities for Asset Export and Bulk Upload (AM-4D.2).
 * Handles binary downloads, Content-Disposition parsing, structured backend error extraction
 * (including JSON errors returned inside Blob responses), client file checks, and export payload building.
 */

import type { AxiosError } from 'axios';
import type {
  AssetExportFormat,
  AssetExportRequest,
  AssetExportScope,
  AssetListParams,
} from '@/features/assets/types/asset.types';

export const ASSET_IMPORT_MAX_FILE_SIZE_MB = 5;
export const ASSET_IMPORT_MAX_FILE_SIZE_BYTES = ASSET_IMPORT_MAX_FILE_SIZE_MB * 1024 * 1024;
export const ASSET_IMPORT_MAX_ROWS = 1000;
export const ASSET_EXPORT_MAX_ROWS = 5000;

export const TOKEN_INVALID_CODES = new Set([
  'TOKEN_EXPIRED',
  'INVALID_TOKEN',
  'TOKEN_SIGNATURE_MISMATCH',
  'TOKEN_CORRUPT',
  'TOKEN_USER_MISMATCH',
  'TOKEN_ORG_MISMATCH',
  'STALE_VALIDATION_TOKEN',
]);

export interface ParsedExportImportError {
  message: string;
  code: string | null;
  status?: number;
  isNetworkError: boolean;
  isTokenInvalidOrExpired: boolean;
  isAuthOrScopeError: boolean;
  isRetryableCommitError: boolean;
}

const INTERNAL_LEAK_PATTERN =
  /(traceback \(most recent call last\)|sqlalchemy\.|psycopg\.|select\s+.+\s+from\s+|insert\s+into\s+)/i;

const MACHINE_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,}$/;

function sanitizeErrorMessage(raw: string, fallback: string): string {
  const trimmed = raw.trim();
  if (!trimmed || INTERNAL_LEAK_PATTERN.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

interface BackendErrorBody {
  error?: string;
  message?: string;
  detail?: unknown;
}

function interpretBackendBody(
  body: BackendErrorBody | null,
  status: number | undefined,
  rawErrorMessage: string | undefined,
  isNetworkError: boolean,
  fallback: string
): ParsedExportImportError {
  let code: string | null = null;
  let message = fallback;

  if (body && typeof body === 'object') {
    const rawDetail = body.detail;
    const rawMsg = typeof body.message === 'string' ? body.message.trim() : '';
    const rawErr = typeof body.error === 'string' ? body.error.trim() : '';

    if (typeof rawDetail === 'string' && MACHINE_CODE_PATTERN.test(rawDetail.trim())) {
      code = rawDetail.trim();
    } else if (rawErr && MACHINE_CODE_PATTERN.test(rawErr)) {
      code = rawErr;
    }

    if (rawMsg) {
      message = sanitizeErrorMessage(rawMsg, fallback);
    } else if (typeof rawDetail === 'string' && !MACHINE_CODE_PATTERN.test(rawDetail.trim())) {
      message = sanitizeErrorMessage(rawDetail, fallback);
    } else if (Array.isArray(rawDetail) && rawDetail.length > 0) {
      const firstItem = rawDetail[0] as { msg?: string } | undefined;
      if (firstItem && typeof firstItem.msg === 'string') {
        message = sanitizeErrorMessage(firstItem.msg, fallback);
      }
    }
  } else if (isNetworkError) {
    message =
      'Network error or request timeout while communicating with the server. Please check your connection and try again.';
  } else if (rawErrorMessage) {
    message = sanitizeErrorMessage(rawErrorMessage, fallback);
  }

  if (status === 403 && message === fallback) {
    message = 'You do not have permission to perform this action.';
  } else if (status === 401 && message === fallback) {
    message = 'Your session has expired. Please sign in again.';
  }

  const isTokenInvalidOrExpired =
    (code !== null && TOKEN_INVALID_CODES.has(code)) ||
    /validation token.*(expired|invalid|tampered|different user|different organization|stale)/i.test(
      message
    );

  const isAuthOrScopeError =
    status === 401 ||
    status === 403 ||
    code === 'FORBIDDEN' ||
    code === 'LOCATION_OUT_OF_SCOPE' ||
    code === 'SELECTED_ASSETS_OUT_OF_SCOPE';

  // Transient network failure, timeout, or 5xx: preserve token so caller can safely retry idempotently
  const isRetryableCommitError =
    !isTokenInvalidOrExpired &&
    !isAuthOrScopeError &&
    (isNetworkError || (typeof status === 'number' && status >= 500));

  return {
    message,
    code,
    status,
    isNetworkError,
    isTokenInvalidOrExpired,
    isAuthOrScopeError,
    isRetryableCommitError,
  };
}

/**
 * Parse Axios / unknown errors synchronously (for JSON endpoints).
 */
export function parseExportImportErrorSync(
  error: unknown,
  fallback = 'An unexpected error occurred while processing your request.'
): ParsedExportImportError {
  const axiosErr = error as AxiosError<BackendErrorBody> | undefined;
  const status = axiosErr?.response?.status;
  const isNetworkError =
    Boolean(axiosErr?.isAxiosError && !axiosErr.response) ||
    axiosErr?.code === 'ECONNABORTED' ||
    axiosErr?.code === 'ERR_NETWORK' ||
    (error instanceof Error && /network error|timeout/i.test(error.message) && !status);

  const body =
    axiosErr?.response?.data &&
    typeof axiosErr.response.data === 'object' &&
    !(axiosErr.response.data instanceof Blob)
      ? axiosErr.response.data
      : null;

  const rawMsg = error instanceof Error ? error.message : undefined;
  return interpretBackendBody(body, status, rawMsg, isNetworkError, fallback);
}

/**
 * Parse Axios / unknown errors asynchronously, decoding JSON error bodies returned inside Blob responses.
 */
export async function parseExportImportError(
  error: unknown,
  fallback = 'An unexpected error occurred while processing your request.'
): Promise<ParsedExportImportError> {
  const axiosErr = error as AxiosError<BackendErrorBody | Blob> | undefined;
  const status = axiosErr?.response?.status;
  const data = axiosErr?.response?.data;

  if (data instanceof Blob) {
    try {
      const text = await data.text();
      const parsed = JSON.parse(text) as BackendErrorBody;
      return interpretBackendBody(parsed, status, undefined, false, fallback);
    } catch {
      // Fallback if blob wasn't JSON
    }
  }

  return parseExportImportErrorSync(error, fallback);
}

/**
 * Extract a safe filename from an HTTP Content-Disposition header.
 */
export function extractContentDispositionFilename(
  disposition: string | undefined | null,
  fallback: string
): string {
  if (!disposition) return fallback;

  // Prefer RFC 5987 filename*=UTF-8''...
  const starMatch = disposition.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i);
  if (starMatch && starMatch[1]) {
    try {
      const decoded = decodeURIComponent(starMatch[1].trim().replace(/^"|"$/g, ''));
      const sanitized = decoded.replace(/[/\\]/g, '_').trim();
      if (sanitized) return sanitized;
    } catch {
      // Ignore malformed encoding and fall through
    }
  }

  // Standard filename="..." or filename=...
  const stdMatch = disposition.match(/filename\s*=\s*"?([^";\r\n]+)"?/i);
  if (stdMatch && stdMatch[1]) {
    const sanitized = stdMatch[1].trim().replace(/[/\\]/g, '_');
    if (sanitized) return sanitized;
  }

  return fallback;
}

/**
 * Initiate a browser file download from an in-memory Blob.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 150);
}

/**
 * Format byte sizes into human-readable labels.
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Client-side usability guard for bulk import files (.csv / .xlsx, <= 5 MB, non-empty).
 * Backend validation remains authoritative.
 */
export function validateImportFileClient(file: File): string | null {
  const lowerName = file.name.toLowerCase();
  const isCsv = lowerName.endsWith('.csv');
  const isXlsx = lowerName.endsWith('.xlsx');

  if (!isCsv && !isXlsx) {
    return `Unsupported file format "${file.name}". Please upload a .csv or .xlsx file.`;
  }

  if (file.size === 0) {
    return `File "${file.name}" is empty. Please upload a file containing asset rows.`;
  }

  if (file.size > ASSET_IMPORT_MAX_FILE_SIZE_BYTES) {
    return `File size (${formatFileSize(file.size)}) exceeds the maximum allowed limit of ${ASSET_IMPORT_MAX_FILE_SIZE_MB} MB.`;
  }

  return null;
}

/**
 * Format ISO validation token expiry timestamp for display (never exposes the raw token).
 */
export function formatTokenExpiry(expiresAt: string | null): string | null {
  if (!expiresAt) return null;
  const parsed = new Date(expiresAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * Build the exact AssetExportRequest payload directly from Asset Master's authoritative listParams.
 */
export function buildAssetExportPayload(options: {
  format: AssetExportFormat;
  scope: AssetExportScope;
  selectedIds: ReadonlySet<string>;
  listParams: AssetListParams;
}): AssetExportRequest {
  const { format, scope, selectedIds, listParams } = options;

  if (scope === 'selected') {
    return {
      format,
      scope: 'selected',
      asset_ids: Array.from(selectedIds),
    };
  }

  const payload: AssetExportRequest = {
    format,
    scope,
    is_category_unassigned: Boolean(listParams.is_category_unassigned),
    include_descendant_locations: listParams.include_descendant_locations ?? true,
    is_location_unassigned: Boolean(listParams.is_location_unassigned),
    is_archived: listParams.is_archived ?? false,
    include_archived: listParams.include_archived ?? false,
    sort_by: listParams.sort_by ?? 'created_at',
    sort_desc: listParams.sort_desc ?? true,
  };

  if (listParams.search) payload.search = listParams.search;
  if (listParams.status) payload.status = listParams.status;
  if (listParams.category_id) payload.category_id = listParams.category_id;
  if (listParams.asset_level) payload.asset_level = listParams.asset_level;
  if (listParams.criticality_rating) payload.criticality_rating = listParams.criticality_rating;
  if (listParams.location_id) payload.location_id = listParams.location_id;
  if (listParams.department_id) payload.department_id = listParams.department_id;
  if (listParams.parent_asset_id) payload.parent_asset_id = listParams.parent_asset_id;
  if (listParams.manufacturer) payload.manufacturer = listParams.manufacturer;

  if (scope === 'current_page') {
    payload.page = listParams.page ?? 1;
    payload.page_size = listParams.page_size ?? 50;
  }

  return payload;
}
