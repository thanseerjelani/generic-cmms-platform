import type { WorkOrderCheckpointEvidence, WorkOrderEvidenceType } from '../types/execution.types';

export type EvidencePreviewKind =
  | 'image'
  | 'video'
  | 'pdf'
  | 'xlsx'
  | 'docx'
  | 'text'
  | 'unsupported';

export interface ParsedSpreadsheetSheet {
  sheetName: string;
  rows: string[][];
}

/** Format byte sizes using crisp tabular-friendly units. */
export function formatEvidenceSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Return uppercase extension pill label (e.g. PNG, MP4, PDF, XLSX, DOCX). */
export function getEvidenceExtensionLabel(fileName: string): string {
  const parts = fileName.trim().split('.');
  if (parts.length < 2) return 'FILE';
  const ext = parts[parts.length - 1]?.toUpperCase();
  return ext || 'FILE';
}

/** Infer MIME type from file extension when server/blob metadata is generic. */
export function inferMimeFromFilename(fileName?: string): string {
  const lower = (fileName ?? '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.txt') || lower.endsWith('.csv') || lower.endsWith('.log')) {
    return 'text/plain';
  }
  return '';
}

/** Resolve the authoritative MIME type for a downloaded evidence blob. */
export function resolveEvidenceMimeType(
  evidence: Pick<WorkOrderCheckpointEvidence, 'content_type' | 'file_name'>,
  blob?: Blob
): string {
  const inferred = inferMimeFromFilename(evidence.file_name);
  const metaMime = (evidence.content_type || '').toLowerCase();
  const blobMime = blob?.type && blob.type !== 'application/octet-stream' ? blob.type : '';
  return (
    (metaMime && metaMime !== 'application/octet-stream' ? metaMime : '') ||
    blobMime ||
    inferred ||
    'application/octet-stream'
  ).toLowerCase();
}

/** Determine which in-app renderer handles this evidence attachment. */
export function getEvidencePreviewKind(
  mime: string,
  fileName: string,
  evidenceType: WorkOrderEvidenceType
): EvidencePreviewKind {
  const lowerMime = mime.toLowerCase();
  const lowerName = fileName.toLowerCase();

  if (lowerMime.startsWith('image/') || evidenceType === 'PHOTO') {
    return 'image';
  }
  if (lowerMime.startsWith('video/') || evidenceType === 'VIDEO') {
    return 'video';
  }
  if (lowerMime.includes('pdf') || lowerName.endsWith('.pdf')) {
    return 'pdf';
  }
  if (
    lowerName.endsWith('.xlsx') ||
    lowerMime.includes('spreadsheetml') ||
    lowerMime.includes('ms-excel')
  ) {
    return 'xlsx';
  }
  if (
    lowerName.endsWith('.docx') ||
    lowerMime.includes('wordprocessingml')
  ) {
    return 'docx';
  }
  if (lowerMime.startsWith('text/') || lowerName.endsWith('.txt') || lowerName.endsWith('.csv')) {
    return 'text';
  }
  return 'unsupported';
}

/** Trigger browser file download from an authenticated Blob. */
export function triggerEvidenceDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Parse `.xlsx` workbook bytes into previewable sheets using SheetJS. */
export async function parseXlsxSheets(buffer: ArrayBuffer): Promise<ParsedSpreadsheetSheet[]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(buffer, { type: 'array' });
  return workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const rows = rawRows.slice(0, 250).map((row) =>
      Array.isArray(row) ? row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))) : []
    );
    return { sheetName, rows };
  });
}

/**
 * Extract readable text paragraphs from `.docx` (`word/document.xml`) using browser-native
 * ZIP central-directory scanning + `DecompressionStream('deflate-raw')` without extra deps.
 */
export async function extractDocxParagraphs(buffer: ArrayBuffer): Promise<string[]> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (PK\x05\x06) within the trailing 64 KB
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid DOCX archive structure.');
  }

  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  const centralDirEnd = Math.min(bytes.length, centralDirOffset + centralDirSize);
  const decoder = new TextDecoder('utf-8');

  let pos = centralDirOffset;
  let targetEntry: { method: number; compSize: number; localHeaderOffset: number } | null = null;

  while (pos + 46 <= centralDirEnd) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);

    const entryName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    if (entryName === 'word/document.xml') {
      targetEntry = { method, compSize, localHeaderOffset };
      break;
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }

  if (!targetEntry) {
    throw new Error('word/document.xml not found inside DOCX.');
  }

  const lh = targetEntry.localHeaderOffset;
  if (lh + 30 > bytes.length || view.getUint32(lh, true) !== 0x04034b50) {
    throw new Error('Invalid DOCX local file header.');
  }
  const lhNameLen = view.getUint16(lh + 26, true);
  const lhExtraLen = view.getUint16(lh + 28, true);
  const dataStart = lh + 30 + lhNameLen + lhExtraLen;
  const compressedSlice = bytes.subarray(dataStart, dataStart + targetEntry.compSize);

  let xmlText = '';
  if (targetEntry.method === 0) {
    xmlText = decoder.decode(compressedSlice);
  } else if (targetEntry.method === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('In-browser deflate decompression is unavailable.');
    }
    const stream = new Blob([compressedSlice]).stream().pipeThrough(
      new DecompressionStream('deflate-raw')
    );
    const decompressedBuf = await new Response(stream).arrayBuffer();
    xmlText = decoder.decode(decompressedBuf);
  } else {
    throw new Error(`Unsupported ZIP compression method ${targetEntry.method}.`);
  }

  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p'))
    .map((pNode) =>
      Array.from(pNode.getElementsByTagNameNS('*', 't'))
        .map((tNode) => tNode.textContent ?? '')
        .join('')
        .trim()
    )
    .filter((line) => line.length > 0);

  return paragraphs;
}
