import type { BadgeTone } from '../../../components/ui/Badge';

export function formatFileSize(bytes: number | null | undefined): string {
  const size = Number(bytes ?? 0);
  if (!Number.isFinite(size) || size <= 0) return '0 B';
  if (size < 1024) return `${size} B`;
  const kb = size / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

export function formatDocumentDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getDocumentTypeBadgeTone(docType: string): BadgeTone {
  const normalized = (docType || '').toUpperCase();
  if (normalized === 'PDF') return 'danger';
  if (normalized === 'PNG' || normalized === 'JPG' || normalized === 'JPEG') {
    return 'success';
  }
  if (normalized === 'TXT' || normalized === 'JSON' || normalized === 'CSV') {
    return 'primary';
  }
  if (normalized === 'DOC' || normalized === 'DOCX') return 'primary';
  if (normalized === 'XLS' || normalized === 'XLSX') return 'success';
  return 'neutral';
}

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const b2 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b3 = i + 2 < bytes.length ? bytes[i + 2] : 0;

    const enc1 = b1 >> 2;
    const enc2 = ((b1 & 3) << 4) | (b2 >> 4);
    const enc3 = ((b2 & 15) << 2) | (b3 >> 6);
    const enc4 = b3 & 63;

    output += BASE64_CHARS[enc1] + BASE64_CHARS[enc2];
    output += i + 1 < bytes.length ? BASE64_CHARS[enc3] : '=';
    output += i + 2 < bytes.length ? BASE64_CHARS[enc4] : '=';
  }
  return output;
}

export function arrayBufferToText(buffer: ArrayBuffer): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  }
  const bytes = new Uint8Array(buffer);
  let result = '';
  for (let i = 0; i < bytes.length; i += 1) {
    result += String.fromCharCode(bytes[i]);
  }
  return result;
}
