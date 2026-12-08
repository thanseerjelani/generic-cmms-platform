/**
 * Pure utility functions and constants for Document Management.
 */

import type { DocumentSummaryCardId } from '@/features/documents/types/document.types';

export const MAX_DOCUMENT_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_DESCRIPTION_LENGTH = 100;

export const ALLOWED_EXTENSION_TO_TYPE: Record<string, string> = {
  '.pdf': 'PDF',
  '.csv': 'CSV',
  '.docx': 'WORD',
  '.json': 'JSON',
  '.txt': 'TXT',
  '.epub': 'EPUB',
  '.jpeg': 'JPEG',
  '.jpg': 'JPG',
  '.png': 'PNG',
  '.xlsx': 'XLSX',
  '.xls': 'XLS',
};

export const ALLOWED_DOCUMENT_EXTENSIONS = Object.keys(ALLOWED_EXTENSION_TO_TYPE);
export const ALLOWED_DOCUMENT_ACCEPT = ALLOWED_DOCUMENT_EXTENSIONS.join(',');

export const DOCUMENT_TYPE_OPTIONS = [
  'PDF',
  'WORD',
  'XLSX',
  'XLS',
  'CSV',
  'JSON',
  'TXT',
  'EPUB',
  'JPEG',
  'JPG',
  'PNG',
] as const;

export const DOCUMENT_TYPE_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: 'PDF', label: 'PDF (.pdf)' },
  { value: 'WORD', label: 'Word (.docx)' },
  { value: 'XLSX', label: 'Excel (.xlsx)' },
  { value: 'XLS', label: 'Excel (.xls)' },
  { value: 'CSV', label: 'CSV (.csv)' },
  { value: 'JSON', label: 'JSON (.json)' },
  { value: 'TXT', label: 'Text (.txt)' },
  { value: 'EPUB', label: 'EPUB (.epub)' },
  { value: 'JPEG', label: 'JPEG (.jpeg)' },
  { value: 'JPG', label: 'JPG (.jpg)' },
  { value: 'PNG', label: 'PNG (.png)' },
];

export const SUPPORTED_FILE_TYPES_SUMMARY =
  'PDF, CSV, DOCX, JSON, TXT, EPUB, Photos (JPEG, JPG, PNG), Excel (XLSX, XLS)';

export const ALLOWED_FILE_TYPES_NOTICE =
  'Only PDF, CSV, DOCX, JSON, TXT, EPUB, Photos (JPEG, JPG, PNG), and Excel files (XLSX, XLS) are allowed.';

export const DEFAULT_VISIBLE_SUMMARY_CARDS: DocumentSummaryCardId[] = [
  'total',
  'asset_specific',
  'team_specific',
  'vendor_specific',
];

export const SUMMARY_CARD_DEFINITIONS: {
  id: DocumentSummaryCardId;
  label: string;
  description: string;
}[] = [
  {
    id: 'total',
    label: 'Total Documents',
    description: 'All documents in system',
  },
  {
    id: 'asset_specific',
    label: 'Asset Specific',
    description: 'Linked to assets',
  },
  {
    id: 'team_specific',
    label: 'Team Specific',
    description: 'Assigned to team members',
  },
  {
    id: 'vendor_specific',
    label: 'Vendor Specific',
    description: 'Linked to vendors',
  },
];

export function detectDocumentType(fileName: string): string | null {
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx === -1) return null;
  const ext = fileName.slice(dotIdx).toLowerCase();
  return ALLOWED_EXTENSION_TO_TYPE[ext] ?? null;
}

export function deriveDefaultDocumentName(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  return base.trim() || fileName.trim() || 'Untitled Document';
}

export function validateDocumentFiles(files: File[]): {
  valid: File[];
  errors: string[];
} {
  const valid: File[] = [];
  const errors: string[] = [];

  for (const file of files) {
    const detected = detectDocumentType(file.name);
    if (!detected) {
      errors.push(
        `"${file.name}" has an unsupported file type. ${ALLOWED_FILE_TYPES_NOTICE}`
      );
      continue;
    }
    if (file.size === 0) {
      errors.push(`"${file.name}" is empty and cannot be uploaded.`);
      continue;
    }
    if (file.size > MAX_DOCUMENT_FILE_SIZE_BYTES) {
      errors.push(`"${file.name}" exceeds the 50 MB maximum file size.`);
      continue;
    }
    valid.push(file);
  }

  return { valid, errors };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  const value = bytes / Math.pow(k, idx);
  return `${idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

export function formatStorageUsed(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toFixed(1)} GB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function formatDocumentDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function parseCommaSeparatedTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );
}

export function getDocumentTypeBadgeClasses(documentType: string): string {
  switch (documentType.toUpperCase()) {
    case 'PDF':
      return 'bg-primary/10 text-primary border-primary/25';
    case 'WORD':
      return 'bg-info/10 text-info border-info/25';
    case 'XLSX':
    case 'XLS':
    case 'CSV':
      return 'bg-success/10 text-success border-success/25';
    case 'PNG':
    case 'JPG':
    case 'JPEG':
      return 'bg-warning/10 text-warning border-warning/25';
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'object' && err !== null) {
    const axiosLike = err as {
      response?: { data?: { message?: string; detail?: string | { msg?: string }[] } };
      message?: string;
    };
    const data = axiosLike.response?.data;
    if (typeof data?.message === 'string' && data.message.trim()) {
      return data.message;
    }
    if (typeof data?.detail === 'string' && data.detail.trim()) {
      return data.detail;
    }
    if (Array.isArray(data?.detail) && data.detail.length > 0 && data.detail[0]?.msg) {
      return data.detail[0].msg;
    }
    if (typeof axiosLike.message === 'string' && axiosLike.message.trim()) {
      return axiosLike.message;
    }
  }
  return fallback;
}
