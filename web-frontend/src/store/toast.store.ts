import { create } from 'zustand';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
  durationMs: number;
}

interface ToastState {
  toasts: ToastItem[];
  push: (toast: Omit<ToastItem, 'id' | 'durationMs'> & { id?: string; durationMs?: number }) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

const DEFAULT_DURATION: Record<ToastType, number> = {
  success: 3500,
  info: 3500,
  warning: 4500,
  error: 5000,
};

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (toast) => {
    const id = toast.id ?? `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const item: ToastItem = {
      id,
      type: toast.type,
      title: toast.title,
      message: toast.message,
      durationMs: toast.durationMs ?? DEFAULT_DURATION[toast.type],
    };
    set((state) => ({ toasts: [...state.toasts, item].slice(-5) }));
    return id;
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  clear: () => set({ toasts: [] }),
}));

export const toast = {
  success: (message: string, title = 'Success') =>
    useToastStore.getState().push({ type: 'success', title, message }),
  error: (message: string, title = 'Error') =>
    useToastStore.getState().push({ type: 'error', title, message }),
  info: (message: string, title = 'Info') =>
    useToastStore.getState().push({ type: 'info', title, message }),
  warning: (message: string, title = 'Warning') =>
    useToastStore.getState().push({ type: 'warning', title, message }),
  dismiss: (id: string) => useToastStore.getState().dismiss(id),
};
