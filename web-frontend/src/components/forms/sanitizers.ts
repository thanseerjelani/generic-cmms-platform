/**
 * Input sanitizers for CMMS form fields.
 * Extracted to avoid react-refresh/only-export-components warnings in component files.
 */

/**
 * Sanitizes input string in real time for NameField:
 * - Allows only ASCII English letters A-Z, a-z, single spaces, apostrophe ('), and hyphen (-).
 * - Disallows leading spaces, leading hyphens, leading apostrophes.
 * - Collapses consecutive spaces into a single space.
 * - Collapses consecutive punctuation (e.g. '', --, '-).
 * - Enforces maxLength.
 *
 * NOTE: Strict ASCII-English name policy; does not support accented or non-Latin letters.
 */
export function sanitizeNameInput(value: string, maxLength: number = 150): string {
  // 1. Remove non-ASCII letters, numbers, and unapproved symbols
  let cleaned = value.replace(/[^A-Za-z\s'-]/g, '');

  // 2. Remove leading spaces, leading hyphens, leading apostrophes
  cleaned = cleaned.replace(/^[\s'-]+/, '');

  // 3. Collapse multiple spaces
  cleaned = cleaned.replace(/\s{2,}/g, ' ');

  // 4. Collapse consecutive punctuation (e.g. --, '', -', '-)
  cleaned = cleaned.replace(/['-]{2,}/g, (match) => match[0]);

  // 5. Enforce maxLength
  if (maxLength && cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength);
  }

  return cleaned;
}

/**
 * Sanitizes input string to only contain digits 0-9.
 * Preserves leading zeros and prevents letters, spaces, signs (+/-), decimals, and exponent notation.
 */
export function sanitizeNumberInput(value: string, maxLength?: number): string {
  let cleaned = value.replace(/\D/g, '');

  if (maxLength !== undefined && cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength);
  }

  return cleaned;
}

/**
 * Sanitizes username input:
 * - Allows only A-Z, a-z, 0-9, period (.), underscore (_), and hyphen (-).
 * - Strips any spaces and other special characters.
 * - Preserves casing without automatic lowercase conversion.
 */
export function sanitizeUsernameInput(value: string, maxLength?: number): string {
  let cleaned = value.replace(/[^A-Za-z0-9._-]/g, '');

  if (maxLength !== undefined && cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength);
  }

  return cleaned;
}
