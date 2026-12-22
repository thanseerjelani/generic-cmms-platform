export function parseBooleanExpected(expectedValue: string | null | undefined): boolean | null {
  const cleaned = expectedValue?.trim().toLowerCase() ?? '';
  if (!cleaned) return null;
  if (cleaned === 'yes' || cleaned === 'true') return true;
  if (cleaned === 'no' || cleaned === 'false') return false;
  return null;
}

export function matchesNumericExpected(
  value: number,
  expectedValue: string | null | undefined
): boolean {
  const expected = expectedValue?.trim() ?? '';
  if (!expected) return true;

  const comparison = expected.match(/^(>=|<=|>|<|=)\s*([+-]?\d+(?:\.\d+)?)$/);
  if (comparison) {
    const bound = Number(comparison[2]);
    if (!Number.isFinite(bound)) return true;
    if (comparison[1] === '>=') return value >= bound;
    if (comparison[1] === '<=') return value <= bound;
    if (comparison[1] === '>') return value > bound;
    if (comparison[1] === '<') return value < bound;
    return value === bound;
  }

  const range = expected.match(
    /^([+-]?\d+(?:\.\d+)?)\s*(?:-|to|–)\s*([+-]?\d+(?:\.\d+)?)$/i
  );
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return true;
    const min = Math.min(a, b);
    const max = Math.max(a, b);
    return value >= min && value <= max;
  }

  const exact = Number(expected);
  if (!Number.isFinite(exact)) return true;
  return value === exact;
}

export function matchesTextExpected(
  value: string,
  expectedValue: string | null | undefined
): boolean {
  const expected = expectedValue?.trim() ?? '';
  if (!expected) return true;
  return value.trim().toLowerCase() === expected.toLowerCase();
}
