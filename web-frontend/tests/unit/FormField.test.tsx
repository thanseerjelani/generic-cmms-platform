import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FormField } from '@/components/forms/FormField';
import { TextField } from '@/components/forms/TextField';

describe('FormField and Controlled Inputs', () => {
  it('renders field label with required asterisk', () => {
    render(
      <FormField id="test-field" label="Equipment Name" required>
        <input id="test-field" />
      </FormField>,
    );

    const label = screen.getByText('Equipment Name');
    expect(label).toBeInTheDocument();
    expect(label.parentElement?.querySelector('.text-destructive')).toBeInTheDocument();
  });

  it('renders helper and description text when provided', () => {
    render(
      <FormField
        id="test-field"
        label="Serial Number"
        description="Enter factory stamped identifier"
        hint="Max 30 chars"
      >
        <input id="test-field" />
      </FormField>,
    );

    expect(screen.getByText('Enter factory stamped identifier')).toBeInTheDocument();
    expect(screen.getByText('Max 30 chars')).toBeInTheDocument();
  });

  it('renders validation error message and sets aria-invalid', () => {
    render(
      <TextField
        id="unit-code"
        label="Unit Code"
        error="Unit code must be unique and non-empty"
      />,
    );

    const input = screen.getByLabelText(/Unit Code/i);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Unit code must be unique and non-empty');
  });

  it('associates label with input using htmlFor and id', () => {
    render(<TextField id="plant-location" label="Plant Location" placeholder="Building B" />);

    const input = screen.getByPlaceholderText('Building B');
    expect(input).toHaveAttribute('id', 'plant-location');
    expect(screen.getByLabelText('Plant Location')).toBe(input);
  });
});
