import { create } from 'zustand';

export type ConfirmVariant = 'destructive' | 'warning' | 'primary';

export interface ConfirmRequestOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: ConfirmVariant;
  showRemarks?: boolean;
  remarksLabel?: string;
  remarksPlaceholder?: string;
  remarksMaxLength?: number;
}

export interface ConfirmResult {
  confirmed: boolean;
  remarks: string;
}

interface ConfirmState {
  isOpen: boolean;
  options: ConfirmRequestOptions | null;
  remarks: string;
  isSubmitting: boolean;
  resolve: ((result: ConfirmResult) => void) | null;
  request: (options: ConfirmRequestOptions) => Promise<ConfirmResult>;
  setRemarks: (value: string) => void;
  confirm: () => Promise<void>;
  cancel: () => void;
  setSubmitting: (value: boolean) => void;
}

const defaultOptions: ConfirmRequestOptions = {
  title: 'Confirm',
  message: 'Are you sure?',
  confirmText: 'Confirm',
  cancelText: 'Cancel',
  variant: 'primary',
  showRemarks: false,
  remarksLabel: 'Remarks (optional)',
  remarksPlaceholder: 'Enter your remarks here...',
  remarksMaxLength: 500,
};

export const useConfirmStore = create<ConfirmState>((set, get) => ({
  isOpen: false,
  options: null,
  remarks: '',
  isSubmitting: false,
  resolve: null,

  request: (options) =>
    new Promise<ConfirmResult>((resolve) => {
      const prev = get().resolve;
      if (prev) prev({ confirmed: false, remarks: '' });

      set({
        isOpen: true,
        options: { ...defaultOptions, ...options },
        remarks: '',
        isSubmitting: false,
        resolve,
      });
    }),

  setRemarks: (value) => {
    const max = get().options?.remarksMaxLength ?? 500;
    set({ remarks: value.slice(0, max) });
  },

  confirm: async () => {
    const { resolve, remarks, isSubmitting } = get();
    if (isSubmitting) return;
    set({ isSubmitting: true });
    resolve?.({ confirmed: true, remarks: remarks.trim() });
    set({ isOpen: false, options: null, remarks: '', isSubmitting: false, resolve: null });
  },

  cancel: () => {
    const { resolve, isSubmitting } = get();
    if (isSubmitting) return;
    resolve?.({ confirmed: false, remarks: '' });
    set({ isOpen: false, options: null, remarks: '', isSubmitting: false, resolve: null });
  },

  setSubmitting: (value) => set({ isSubmitting: value }),
}));

/** Promise-based confirm helper usable from any page/handler. */
export function confirmAction(options: ConfirmRequestOptions): Promise<ConfirmResult> {
  return useConfirmStore.getState().request(options);
}

export function confirmDelete(message: string, title = 'Confirm Delete'): Promise<ConfirmResult> {
  return confirmAction({
    title,
    message,
    confirmText: 'Delete',
    cancelText: 'Cancel',
    variant: 'destructive',
    showRemarks: false,
  });
}
