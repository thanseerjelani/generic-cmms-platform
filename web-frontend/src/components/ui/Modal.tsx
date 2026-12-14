import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  children,
  className = '',
  'data-testid': testId,
}) => {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      let raf1 = 0;
      let raf2 = 0;
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setEntered(true);
        });
      });

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          onClose();
        }
      };

      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);

      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
        document.body.style.overflow = originalOverflow;
        window.removeEventListener('keydown', handleKeyDown);
      };
    }

    setEntered(false);
    if (!shouldRender) return;

    const isTestOrReducedMotion =
      import.meta.env.MODE === 'test' ||
      (typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    if (isTestOrReducedMotion) {
      setShouldRender(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setShouldRender(false);
    }, 240);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isOpen, onClose, shouldRender]);

  if (!shouldRender) return null;

  const modalContent = (
    <div
      data-testid={testId || 'modal-backdrop'}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto transition-opacity duration-200 ease-out ${
        entered ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onClick={onClose}
    >
      <div
        className={`relative z-10 w-full rounded-xl border border-border bg-card p-6 shadow-xl space-y-4 my-auto will-change-[transform,opacity] transition-[transform,opacity] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          entered
            ? 'opacity-100 translate-y-0 scale-100'
            : 'opacity-0 translate-y-4 scale-95'
        } ${/\bmax-w-/.test(className) ? '' : 'max-w-md'} ${className}`}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return modalContent;
  }

  return createPortal(modalContent, document.body);
};

