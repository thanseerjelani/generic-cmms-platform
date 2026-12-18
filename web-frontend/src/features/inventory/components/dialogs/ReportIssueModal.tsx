import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatQuantity } from '@/features/inventory/utils/inventory.utils';
import type { StockRequest } from '@/features/inventory/types/inventory.types';

export const ISSUE_CATEGORIES = ['Wear and Tear', 'Calibration Drift', 'Other'] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

const IMAGE_VIDEO_ACCEPT = 'image/png,image/jpeg,image/jpg,video/mp4,video/quicktime,video/webm,.png,.jpg,.jpeg,.mp4,.mov,.webm';

export interface ReportIssuePayload {
  quantity: number;
  category: IssueCategory;
  customCategory: string;
  description: string;
  files: File[];
}

export interface ReportIssueModalProps {
  request: StockRequest | null;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: ReportIssuePayload) => void;
}

export function ReportIssueModal({
  request,
  isSubmitting,
  onClose,
  onSubmit,
}: ReportIssueModalProps) {
  const remaining = request ? Number(request.remaining_quantity) : 0;
  const [quantity, setQuantity] = useState('');
  const [category, setCategory] = useState<IssueCategory | ''>('');
  const [customCategory, setCustomCategory] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    setQuantity('');
    setCategory('');
    setCustomCategory('');
    setDescription('');
    setFiles([]);
    setFileError(null);
  }, [request?.id]);

  const parsed = Number(quantity);
  const exceedsRemaining = quantity.trim() !== '' && Number.isFinite(parsed) && parsed > remaining;
  const categoryOk = category === 'Other' ? customCategory.trim().length > 0 : category !== '';
  const valid = Number.isFinite(parsed) && parsed > 0 && parsed <= remaining && categoryOk && !fileError;
  const remainingLabel = formatQuantity(remaining);

  const handleFiles = (selected: FileList | null) => {
    const next = Array.from(selected ?? []);
    const invalid = next.find((file) => {
      const name = file.name.toLowerCase();
      return !/\.(png|jpe?g|mp4|mov|webm)$/.test(name);
    });
    if (invalid) {
      setFileError('Only image or video files are allowed (png, jpg, jpeg, mp4, mov, webm).');
      setFiles([]);
      return;
    }
    setFileError(null);
    setFiles(next);
  };

  return (
    <Modal isOpen={request !== null} onClose={onClose} data-testid="report-issue-modal">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-foreground">Report Issue</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close report issue"
          className="text-lg leading-none text-muted-foreground hover:text-foreground"
        >
          ×
        </button>
      </div>

      <label className="block text-sm font-medium text-foreground" htmlFor="report-issue-tool-name">
        Tool Name
      </label>
      <input
        id="report-issue-tool-name"
        value={request?.material_name ?? ''}
        readOnly
        data-testid="report-issue-tool-name"
        className="h-10 w-full rounded-md border border-input bg-muted px-3 text-sm text-muted-foreground"
      />

      <label className="block text-sm font-medium text-foreground" htmlFor="report-issue-qty">
        Issue Quantity
      </label>
      <input
        id="report-issue-qty"
        type="number"
        min={1}
        step={1}
        value={quantity}
        onChange={(e) => setQuantity(e.target.value)}
        data-testid="report-issue-quantity"
        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <p className="text-sm text-muted-foreground" data-testid="report-issue-remaining">
        Remaining quantity: {remainingLabel}. You cannot report more than this.
      </p>
      {exceedsRemaining && (
        <p className="text-sm text-destructive" data-testid="report-issue-quantity-error">
          Remaining quantity: {remainingLabel}. You cannot report more than this.
        </p>
      )}

      <label className="block text-sm font-medium text-foreground" htmlFor="report-issue-category">
        Issue Category
      </label>
      <select
        id="report-issue-category"
        value={category}
        onChange={(e) => setCategory(e.target.value as IssueCategory | '')}
        data-testid="report-issue-category"
        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value="">Select issue category</option>
        {ISSUE_CATEGORIES.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>

      {category === 'Other' && (
        <>
          <label className="block text-sm font-medium text-foreground" htmlFor="report-issue-custom-category">
            Custom Category
          </label>
          <input
            id="report-issue-custom-category"
            type="text"
            value={customCategory}
            onChange={(e) => setCustomCategory(e.target.value)}
            placeholder="Type category"
            data-testid="report-issue-custom-category"
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </>
      )}

      <label className="block text-sm font-medium text-foreground" htmlFor="report-issue-description">
        Description <span className="font-normal text-muted-foreground">(optional)</span>
      </label>
      <textarea
        id="report-issue-description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        data-testid="report-issue-description"
        className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />

      <label className="block text-sm font-medium text-foreground" htmlFor="report-issue-files">
        Attach Image / Video (optional)
      </label>
      <input
        id="report-issue-files"
        type="file"
        multiple
        accept={IMAGE_VIDEO_ACCEPT}
        onChange={(e) => handleFiles(e.target.files)}
        data-testid="report-issue-files"
        className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground"
      />
      {files.length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="report-issue-file-names">
          {files.map((file) => file.name).join(', ')}
        </p>
      )}
      {fileError && (
        <p className="text-sm text-destructive" data-testid="report-issue-file-error">
          {fileError}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={!valid}
          isLoading={isSubmitting}
          onClick={() =>
            onSubmit({
              quantity: parsed,
              category: category as IssueCategory,
              customCategory: customCategory.trim(),
              description: description.trim(),
              files,
            })
          }
          data-testid="report-issue-submit"
        >
          OK
        </Button>
      </div>
    </Modal>
  );
}
