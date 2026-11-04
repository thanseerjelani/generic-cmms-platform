import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

describe('ConfirmDialog', () => {
  it('does not render when isOpen is false', () => {
    render(
      <ConfirmDialog
        isOpen={false}
        title="Revoke Role?"
        description="This will remove permissions."
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Revoke Role?')).not.toBeInTheDocument();
  });

  it('renders title, description and default button labels when open', () => {
    render(
      <ConfirmDialog
        isOpen={true}
        title="Confirm Decommission"
        description="Are you sure you want to proceed?"
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByText('Confirm Decommission')).toBeInTheDocument();
    expect(screen.getByText('Are you sure you want to proceed?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('renders custom confirm and cancel labels', () => {
    render(
      <ConfirmDialog
        isOpen={true}
        title="Revoke Admin Role"
        confirmText="Revoke Role"
        cancelText="Keep Role"
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: 'Revoke Role' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep Role' })).toBeInTheDocument();
  });

  describe('Semantic Variants and Styling', () => {
    it('applies destructive styling and button variant for destructive variant', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          variant="destructive"
          title="Delete Asset"
          confirmText="Delete"
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      );

      const confirmBtn = screen.getByRole('button', { name: 'Delete' });
      expect(confirmBtn).toHaveClass('bg-destructive');
    });

    it('applies warning styling for warning variant', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          variant="warning"
          title="Suspend User"
          confirmText="Suspend"
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      );

      const confirmBtn = screen.getByRole('button', { name: 'Suspend' });
      expect(confirmBtn).toHaveClass('bg-destructive');
    });

    it('applies primary button variant for primary variant', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          variant="primary"
          title="Reactivate Account"
          confirmText="Reactivate"
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      );

      const confirmBtn = screen.getByRole('button', { name: 'Reactivate' });
      expect(confirmBtn).toHaveClass('bg-primary');
    });

    it('applies primary button variant for neutral variant by default', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          variant="neutral"
          title="Acknowledge Notification"
          confirmText="Acknowledge"
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      );

      const confirmBtn = screen.getByRole('button', { name: 'Acknowledge' });
      expect(confirmBtn).toHaveClass('bg-primary');
    });

    it('allows overriding confirm button variant regardless of dialog variant', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          variant="warning"
          confirmButtonVariant="primary"
          title="Notice"
          confirmText="Acknowledge"
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      );

      const confirmBtn = screen.getByRole('button', { name: 'Acknowledge' });
      expect(confirmBtn).toHaveClass('bg-primary');
      expect(confirmBtn).not.toHaveClass('bg-destructive');
    });
  });

  describe('Icons and Contextual Children', () => {
    it('renders custom icon when provided', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          title="With Custom Icon"
          icon={<span data-testid="custom-test-icon">⚡</span>}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      );

      expect(screen.getByTestId('custom-test-icon')).toBeInTheDocument();
    });

    it('suppresses icon when icon prop is null', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          title="No Icon"
          icon={null}
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      );

      const titleEl = screen.getByText('No Icon');
      expect(titleEl.parentElement?.querySelector('svg')).toBeNull();
    });

    it('renders contextual children (warning banner, details)', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          title="Revoke Admin"
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        >
          <div data-testid="last-admin-banner">
            Last-Admin Protection Warning
          </div>
        </ConfirmDialog>
      );

      expect(screen.getByTestId('last-admin-banner')).toBeInTheDocument();
      expect(screen.getByText('Last-Admin Protection Warning')).toBeInTheDocument();
    });
  });

  describe('User Interactions and Callbacks', () => {
    it('calls onConfirm when confirm button is clicked', async () => {
      const onConfirm = vi.fn();
      render(
        <ConfirmDialog
          isOpen={true}
          title="Confirm Action"
          onClose={vi.fn()}
          onConfirm={onConfirm}
        />
      );

      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Confirm' }));
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when cancel button is clicked', async () => {
      const onClose = vi.fn();
      render(
        <ConfirmDialog
          isOpen={true}
          title="Cancel Action"
          onClose={onClose}
          onConfirm={vi.fn()}
        />
      );

      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when clicking the modal backdrop', () => {
      const onClose = vi.fn();
      render(
        <ConfirmDialog
          isOpen={true}
          title="Backdrop Test"
          onClose={onClose}
          onConfirm={vi.fn()}
        />
      );

      const backdrop = screen.getByTestId('modal-backdrop');
      fireEvent.click(backdrop);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when Escape key is pressed', () => {
      const onClose = vi.fn();
      render(
        <ConfirmDialog
          isOpen={true}
          title="Escape Test"
          onClose={onClose}
          onConfirm={vi.fn()}
        />
      );

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe('Disabled State', () => {
    it('disables confirm and cancel buttons when isDisabled is true', async () => {
      const onConfirm = vi.fn();
      render(
        <ConfirmDialog
          isOpen={true}
          isDisabled={true}
          title="Disabled Dialog"
          onClose={vi.fn()}
          onConfirm={onConfirm}
        />
      );

      const confirmBtn = screen.getByRole('button', { name: 'Confirm' });
      const cancelBtn = screen.getByRole('button', { name: 'Cancel' });

      expect(confirmBtn).toBeDisabled();
      expect(cancelBtn).toBeDisabled();

      fireEvent.click(confirmBtn);
      expect(onConfirm).not.toHaveBeenCalled();
    });
  });

  describe('Loading State and Async Safety', () => {
    it('disables repeated submissions and closes when isLoading is true (controlled)', () => {
      const onConfirm = vi.fn();
      const onClose = vi.fn();

      render(
        <ConfirmDialog
          isOpen={true}
          isLoading={true}
          title="Submitting"
          onClose={onClose}
          onConfirm={onConfirm}
        />
      );

      const confirmBtn = screen.getByRole('button', { name: 'Confirm' });
      const cancelBtn = screen.getByRole('button', { name: 'Cancel' });

      expect(confirmBtn).toBeDisabled();
      expect(cancelBtn).toBeDisabled();

      // Clicking confirm does nothing
      fireEvent.click(confirmBtn);
      expect(onConfirm).not.toHaveBeenCalled();

      // Clicking cancel does not call onClose
      fireEvent.click(cancelBtn);
      expect(onClose).not.toHaveBeenCalled();

      // Clicking backdrop does not call onClose
      const backdrop = screen.getByTestId('modal-backdrop');
      fireEvent.click(backdrop);
      expect(onClose).not.toHaveBeenCalled();

      // Pressing Escape does not call onClose
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();
    });

    it('automatically tracks async confirmation callbacks and prevents interruption during execution', async () => {
      let resolveAsync: () => void = () => {};
      const asyncConfirm = vi.fn().mockImplementation(() => {
        return new Promise<void>((resolve) => {
          resolveAsync = resolve;
        });
      });
      const onClose = vi.fn();

      render(
        <ConfirmDialog
          isOpen={true}
          title="Async Confirmation"
          onClose={onClose}
          onConfirm={asyncConfirm}
        />
      );

      const confirmBtn = screen.getByRole('button', { name: 'Confirm' });
      const cancelBtn = screen.getByRole('button', { name: 'Cancel' });

      // Trigger async confirmation
      fireEvent.click(confirmBtn);
      expect(asyncConfirm).toHaveBeenCalledTimes(1);

      // Dialog is now in loading state
      await waitFor(() => {
        expect(confirmBtn).toBeDisabled();
        expect(cancelBtn).toBeDisabled();
      });

      // Escape key is blocked during execution
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(onClose).not.toHaveBeenCalled();

      // Resolve the promise
      resolveAsync();

      // Once resolved, loading clears
      await waitFor(() => {
        expect(confirmBtn).not.toBeDisabled();
        expect(cancelBtn).not.toBeDisabled();
      });
    });
  });

  describe('Accessibility Behavior', () => {
    it('provides accessible role and labelling attributes', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          title="Accessible Title"
          description="Accessible Description"
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      );

      const dialog = screen.getByRole('alertdialog');
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(dialog).toHaveAttribute('aria-labelledby', 'confirm-dialog-title');
      expect(dialog).toHaveAttribute('aria-describedby', 'confirm-dialog-description');

      expect(screen.getByText('Accessible Title')).toHaveAttribute('id', 'confirm-dialog-title');
      expect(screen.getByText('Accessible Description')).toHaveAttribute(
        'id',
        'confirm-dialog-description'
      );
    });

    it('omits aria-describedby when description is not provided', () => {
      render(
        <ConfirmDialog
          isOpen={true}
          title="No Description Title"
          onClose={vi.fn()}
          onConfirm={vi.fn()}
        />
      );

      const dialog = screen.getByRole('alertdialog');
      expect(dialog).not.toHaveAttribute('aria-describedby');
    });
  });
});
