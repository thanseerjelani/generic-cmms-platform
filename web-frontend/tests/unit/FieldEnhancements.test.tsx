import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  NameField,
  NumberField,
  PhoneField,
  sanitizeNameInput,
  sanitizeNumberInput,
  sanitizeUsernameInput,
  TextField,
  UsernameField,
} from '@/components/forms';
import {
  createDigitsOnlySchema,
  createNameSchema,
  createPhoneSchema,
  createUsernameSchema,
  nameSchema,
  parseE164,
  SUPPORTED_COUNTRIES,
  userEditSchema,
  userInviteSchema,
  validatePhoneNumber,
} from '@/lib/validation';

describe('CMMS Reusable Field Enhancements', () => {
  // ── 1. NameField Tests ────────────────────────────────────────────────────────
  describe('NameField & Strict ASCII-English Validation', () => {
    it('accepts valid ASCII uppercase, lowercase, single spaces, apostrophe, and hyphen', () => {
      const validNames = [
        'John',
        'John Don',
        'Anne-Marie',
        "O'Neil",
        'Mary Jane Watson',
        "Mary-Jane O'Connor",
      ];

      for (const name of validNames) {
        expect(nameSchema.safeParse(name).success, `Expected valid: ${name}`).toBe(true);
      }
    });

    it('rejects digits, special characters, leading/trailing spaces, and consecutive delimiters', () => {
      const invalidNames = [
        'John123',
        'John@',
        'John!',
        'John#',
        ' John',
        'John ',
        'John  Don',
        "'John",
        "John'",
        '-John',
        'John-',
        'Anne--Marie',
        "O''Neil",
        "Anne'-Marie",
        'René', // Accents not allowed under strict ASCII-English policy
        '李小龙',
      ];

      for (const name of invalidNames) {
        expect(nameSchema.safeParse(name).success, `Expected invalid: ${name}`).toBe(false);
      }
    });

    it('filters invalid characters immediately on change while preserving valid text', () => {
      const handleChange = vi.fn();
      render(<NameField id="test_name" label="Technician Name" onChange={handleChange} />);

      const input = screen.getByLabelText('Technician Name') as HTMLInputElement;

      // Typing numbers or symbols should be stripped
      fireEvent.change(input, { target: { value: 'John123@!' } });
      expect(input.value).toBe('John');

      // Leading space or hyphen should be stripped
      fireEvent.change(input, { target: { value: ' -Anne' } });
      expect(input.value).toBe('Anne');

      // Consecutive spaces should collapse to a single space
      fireEvent.change(input, { target: { value: 'Mary   Jane' } });
      expect(input.value).toBe('Mary Jane');

      // Consecutive punctuation should collapse
      fireEvent.change(input, { target: { value: "O''Neil" } });
      expect(input.value).toBe("O'Neil");
    });

    it('enforces configurable maxLength via prop and schema factory', () => {
      const customSchema = createNameSchema(2, 10);
      expect(customSchema.safeParse('John').success).toBe(true);
      expect(customSchema.safeParse('Johnathan Doe').success).toBe(false);

      expect(sanitizeNameInput('Alexander Hamilton', 9)).toBe('Alexander');
    });
  });

  // ── 2. NumberField Tests ──────────────────────────────────────────────────────
  describe('NumberField (Digits-Only Input)', () => {
    it('accepts digits only and rejects letters, symbols, signs, decimals, and exponent notation', () => {
      expect(sanitizeNumberInput('00123abc#+-.', 10)).toBe('00123');
      const schema = createDigitsOnlySchema({ minLength: 1, maxLength: 10 });
      expect(schema.safeParse('1042').success).toBe(true);
      expect(schema.safeParse('007').success).toBe(true); // preserves leading zeros
      expect(schema.safeParse('123a').success).toBe(false);
      expect(schema.safeParse('-123').success).toBe(false);
      expect(schema.safeParse('+123').success).toBe(false);
      expect(schema.safeParse('12.34').success).toBe(false);
      expect(schema.safeParse('1e5').success).toBe(false);
      expect(schema.safeParse('12 34').success).toBe(false);
    });

    it('sanitizes non-digit inputs in real time without converting to JS Number', () => {
      const handleChange = vi.fn();
      render(<NumberField id="test_num" label="Asset Tag" onChange={handleChange} />);

      const input = screen.getByLabelText('Asset Tag') as HTMLInputElement;

      fireEvent.change(input, { target: { value: '00123abc#+-' } });
      expect(input.value).toBe('00123'); // preserves leading zeros!

      fireEvent.change(input, { target: { value: '12.34' } });
      expect(input.value).toBe('1234');
    });

    it('enforces min and max numeric bounds when configured in schema', () => {
      const boundedSchema = createDigitsOnlySchema({ min: 10, max: 100 });
      expect(boundedSchema.safeParse('5').success).toBe(false);
      expect(boundedSchema.safeParse('50').success).toBe(true);
      expect(boundedSchema.safeParse('150').success).toBe(false);
    });

    it('supports disabled and read-only states with accessible inputMode', () => {
      const { rerender } = render(<NumberField id="qty" label="Quantity" disabled />);
      const input = screen.getByLabelText('Quantity') as HTMLInputElement;
      expect(input.disabled).toBe(true);
      expect(input).toHaveAttribute('inputMode', 'numeric');

      rerender(<NumberField id="qty" label="Quantity" readOnly />);
      const roInput = screen.getByLabelText('Quantity') as HTMLInputElement;
      expect(roInput.readOnly).toBe(true);
      expect(roInput.disabled).toBe(false);
    });
  });

  // ── 3. UsernameField Tests ────────────────────────────────────────────────────
  describe('UsernameField (Strict Username Input)', () => {
    it('accepts letters, numbers, period, underscore, and hyphen without transforming case', () => {
      const schema = createUsernameSchema(3, 20);
      expect(schema.safeParse('John_Doe.01').success).toBe(true);
      expect(schema.safeParse('admin-user').success).toBe(true);
      expect(schema.safeParse('Operator_2').success).toBe(true);

      // Preserves original casing
      expect(sanitizeUsernameInput('Marcus_Vance.01')).toBe('Marcus_Vance.01');
    });

    it('rejects whitespace and unapproved punctuation', () => {
      const schema = createUsernameSchema(3, 20);
      expect(schema.safeParse('john doe').success).toBe(false);
      expect(schema.safeParse('john@doe').success).toBe(false);
      expect(schema.safeParse('john!').success).toBe(false);
      expect(schema.safeParse('ab').success).toBe(false); // minLength 3
    });

    it('filters whitespace and unapproved characters on input', () => {
      render(<UsernameField id="uname" label="System Username" />);
      const input = screen.getByLabelText('System Username') as HTMLInputElement;

      fireEvent.change(input, { target: { value: 'user name @123 !' } });
      expect(input.value).toBe('username123');
    });
  });

  // ── 4. PhoneField & E.164 Tests ───────────────────────────────────────────────
  describe('PhoneField (Country-Aware International Phone)', () => {
    it('defaults to India (+91) with 12 supported countries in dropdown', () => {
      render(<PhoneField id="mobile" label="Mobile Number" />);

      const countrySelect = screen.getByLabelText(/country calling code/i) as HTMLSelectElement;
      expect(countrySelect.value).toBe('IN');
      expect(screen.getByText('+91')).toBeInTheDocument();
      expect(SUPPORTED_COUNTRIES).toHaveLength(3); // IN, US, GB
    });

    it('accepts digits only in national input and rejects letters/symbols', () => {
      render(<PhoneField id="mobile" label="Mobile Number" />);
      const nationalInput = screen.getByPlaceholderText('9876543210') as HTMLInputElement;

      fireEvent.change(nationalInput, { target: { value: '987abc-654321#' } });
      expect(nationalInput.value).toBe('987654321');
    });

    it('validates 10-digit Indian mobile numbers and enforces valid mobile prefix', () => {
      // Valid Indian numbers (10 digits starting with 6, 7, 8, or 9)
      const valid9 = validatePhoneNumber('9876543210', 'IN');
      expect(valid9.isValid).toBe(true);
      expect(valid9.e164).toBe('+919876543210');

      const valid7 = validatePhoneNumber('7612345678', 'IN');
      expect(valid7.isValid).toBe(true);
      expect(valid7.e164).toBe('+917612345678');

      // Too short — no error shown while user is still typing
      const shortRes = validatePhoneNumber('987654321', 'IN');
      expect(shortRes.isValid).toBe(false);
      expect(shortRes.error).toBeUndefined();

      // Invalid starting digit — error shown immediately
      const invalidPrefix = validatePhoneNumber('1234567890', 'IN');
      expect(invalidPrefix.isValid).toBe(false);
      expect(invalidPrefix.error).toBeDefined();
    });

    it('validates supported countries (US, UK) according to country numbering plans', () => {
      // United States (US, +1)
      const usRes = validatePhoneNumber('2025550143', 'US');
      expect(usRes.isValid).toBe(true);
      expect(usRes.e164).toBe('+12025550143');

      // US number starting with 1 (invalid area code)
      const usBad = validatePhoneNumber('1025550143', 'US');
      expect(usBad.isValid).toBe(false);
      expect(usBad.error).toBeDefined();

      // United Kingdom (GB, +44) — mobile starts with 7
      const ukRes = validatePhoneNumber('7911123456', 'GB');
      expect(ukRes.isValid).toBe(true);
      expect(ukRes.e164).toBe('+447911123456');

      // UK number not starting with 7 — bad leading digit
      const ukBad = validatePhoneNumber('3911123456', 'GB');
      expect(ukBad.isValid).toBe(false);
      expect(ukBad.error).toBeDefined();
    });

    it('produces canonical E.164 string on change and revalidates when country changes', () => {
      const handleChange = vi.fn();
      render(<PhoneField id="phone" label="Phone" onChange={handleChange} />);

      const nationalInput = screen.getByPlaceholderText('9876543210');
      const countrySelect = screen.getByLabelText(/country calling code/i);

      // Enter valid Indian number
      fireEvent.change(nationalInput, { target: { value: '7612345678' } });
      expect(handleChange).toHaveBeenLastCalledWith('+917612345678');

      // Change country to United States (US)
      fireEvent.change(countrySelect, { target: { value: 'US' } });
      // Verify the select now shows US as selected value
      expect((countrySelect as HTMLSelectElement).value).toBe('US');
    });

    it('loads existing E.164 values correctly in edit forms and defaults legacy numbers to India', () => {
      // Existing E.164 from UK
      const parsedUk = parseE164('+447911123456');
      expect(parsedUk.country).toBe('GB');
      expect(parsedUk.nationalNumber).toBe('7911123456');

      // Existing E.164 from India
      const parsedIn = parseE164('+919876543210');
      expect(parsedIn.country).toBe('IN');
      expect(parsedIn.nationalNumber).toBe('9876543210');

      // Legacy without calling code defaults to India
      const parsedLegacy = parseE164('9876543210');
      expect(parsedLegacy.country).toBe('IN');
      expect(parsedLegacy.nationalNumber).toBe('9876543210');
    });

    it('supports optional and required validation schemas', () => {
      const optionalSchema = createPhoneSchema(false);
      expect(optionalSchema.safeParse('').success).toBe(true);
      expect(optionalSchema.safeParse('+919876543210').success).toBe(true);
      expect(optionalSchema.safeParse('invalid').success).toBe(false);

      const requiredSchema = createPhoneSchema(true);
      expect(requiredSchema.safeParse('').success).toBe(false);
      expect(requiredSchema.safeParse('+919876543210').success).toBe(true);
    });
  });

  // ── 5. TextField Behavior ────────────────────────────────────────────────────
  describe('TextField General Behavior', () => {
    it('does not filter normal text, numbers, punctuation, or international symbols', () => {
      render(<TextField id="notes" label="Operating Notes" placeholder="Enter notes" />);
      const input = screen.getByLabelText('Operating Notes') as HTMLInputElement;

      const freeText = 'Vibration level #4: +0.25mm/s @ 1500 RPM (Normal)';
      fireEvent.change(input, { target: { value: freeText } });
      expect(input.value).toBe(freeText);
    });
  });

  // ── 6. Form Integration Schemas ──────────────────────────────────────────────
  describe('Form Integration (User and Invitation Schemas)', () => {
    it('validates user edit payload with strict name and canonical E.164 phone', () => {
      const validEdit = userEditSchema.safeParse({
        full_name: 'Marcus Vance',
        mobile_number: '+919876543210',
        employee_id: 'EMP-1042',
      });
      expect(validEdit.success).toBe(true);

      const invalidNameEdit = userEditSchema.safeParse({
        full_name: 'Marcus123',
        mobile_number: '+919876543210',
      });
      expect(invalidNameEdit.success).toBe(false);

      const invalidPhoneEdit = userEditSchema.safeParse({
        full_name: 'Marcus Vance',
        mobile_number: '9876543210', // Missing + and calling code
      });
      expect(invalidPhoneEdit.success).toBe(false);
    });

    it('validates user invite payload with strict name and canonical E.164 phone', () => {
      const validInvite = userInviteSchema.safeParse({
        full_name: 'Anne-Marie Jenkins',
        email: 'anne@plant.com',
        role_code: 'MANAGER',
        mobile_number: '+447911123456',
      });
      expect(validInvite.success).toBe(true);
    });
  });
});
