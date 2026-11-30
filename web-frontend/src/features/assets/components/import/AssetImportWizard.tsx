/**
 * AssetImportWizard Component.
 * Orchestrates the three-step Bulk Asset Upload workflow, matching LocationImportWizard's
 * page-based layout and visual design while integrating with AM-4D.1 Asset contracts:
 * - Step 1: Select & Upload (Blank/Sample CSV & XLSX templates, 5 MB guard)
 * - Step 2: Dry-Run Validation (authoritative diagnostics, paginated preview)
 * - Step 3: Atomic Commit (idempotent retry protection, generated Asset Codes)
 */

import React, { useCallback, useRef, useState } from 'react';
import { SetupStepper, type SetupStepperStep } from '@/components/ui/SetupStepper';
import { useAssetImportMutations } from '@/features/assets/hooks/useAssetImportMutations';
import { AssetImportStepUpload } from '@/features/assets/components/import/AssetImportStepUpload';
import { AssetImportStepValidate } from '@/features/assets/components/import/AssetImportStepValidate';
import { AssetImportStepCommit } from '@/features/assets/components/import/AssetImportStepCommit';
import { toast } from '@/store/toast.store';
import type {
  AssetImportCommitResponse,
  AssetImportValidationResponse,
} from '@/features/assets/types/asset.types';

const WIZARD_STEPS: SetupStepperStep[] = [
  {
    id: 'upload',
    label: '1. Select & Upload',
    description: 'Template & file selection',
  },
  {
    id: 'validate',
    label: '2. Dry-Run Validation',
    description: 'Integrity checks & error diagnostics',
  },
  {
    id: 'commit',
    label: '3. Atomic Commit',
    description: 'Persistence with signed token',
  },
];

export interface AssetImportWizardProps {
  onImportSuccess?: (result: AssetImportCommitResponse) => void;
}

export const AssetImportWizard: React.FC<AssetImportWizardProps> = ({ onImportSuccess }) => {
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Strictly in-memory ephemeral validation & commit responses (never persisted to storage)
  const [validationResult, setValidationResult] = useState<AssetImportValidationResponse | null>(
    null
  );
  const [commitResult, setCommitResult] = useState<AssetImportCommitResponse | null>(null);

  // Monotonic sequence & synchronous double-click guards
  const validationSeqRef = useRef(0);
  const validateInFlightRef = useRef(false);
  const commitInFlightRef = useRef(false);

  const {
    downloadTemplate,
    downloadingKey,
    downloadError,
    validateImport,
    isValidating,
    validateError,
    commitImport,
    isCommitting,
    commitError,
    resetCommitError,
    resetAll,
  } = useAssetImportMutations({
    onCommitSuccess: (data) => {
      setCommitResult(data);
      // Clear validation token immediately on confirmed success while preserving receipt display
      setValidationResult((prev) =>
        prev ? { ...prev, validation_token: null, can_commit: false } : null
      );
      toast.success(
        data.already_committed
          ? `Import already completed (${data.imported_count} assets).`
          : `Successfully imported ${data.imported_count} asset(s).`
      );
      onImportSuccess?.(data);
    },
    onCommitError: (parsedErr) => {
      if (parsedErr.isTokenInvalidOrExpired || parsedErr.isAuthOrScopeError) {
        // Explicit invalid/expired token or auth/scope rejection: clear token and prompt re-validation
        setValidationResult((prev) =>
          prev ? { ...prev, validation_token: null, can_commit: false } : null
        );
      }
      // Transient network/timeout/5xx errors intentionally preserve validation_token for safe idempotent retry
      toast.error(parsedErr.message);
    },
  });

  const handleFileSelect = useCallback(
    (file: File | null) => {
      validationSeqRef.current += 1;
      setSelectedFile(file);
      setValidationResult(null);
      setCommitResult(null);
      resetAll();
    },
    [resetAll]
  );

  const executeValidation = useCallback(
    async (file: File) => {
      if (validateInFlightRef.current) return;
      validateInFlightRef.current = true;
      const requestId = ++validationSeqRef.current;
      setCurrentStep(2);
      setValidationResult(null);
      setCommitResult(null);
      resetCommitError();

      try {
        const result = await validateImport(file);
        if (validationSeqRef.current !== requestId) {
          return;
        }
        setValidationResult(result);
      } catch {
        // Error captured in validateError
      } finally {
        validateInFlightRef.current = false;
      }
    },
    [validateImport, resetCommitError]
  );

  const handleStartValidation = useCallback(() => {
    if (!selectedFile || isValidating) return;
    void executeValidation(selectedFile);
  }, [selectedFile, isValidating, executeValidation]);

  const handleRevalidate = useCallback(() => {
    if (!selectedFile || isValidating) return;
    void executeValidation(selectedFile);
  }, [selectedFile, isValidating, executeValidation]);

  const handleReplaceFile = useCallback(() => {
    if (isValidating || isCommitting) return;
    validationSeqRef.current += 1;
    setSelectedFile(null);
    setValidationResult(null);
    setCommitResult(null);
    resetAll();
    setCurrentStep(1);
  }, [isValidating, isCommitting, resetAll]);

  const handleProceedToCommit = useCallback(() => {
    if (
      validationResult &&
      validationResult.can_commit &&
      validationResult.error_rows === 0 &&
      validationResult.validation_token
    ) {
      resetCommitError();
      setCurrentStep(3);
    }
  }, [validationResult, resetCommitError]);

  const handleExecuteCommit = useCallback(async () => {
    if (isCommitting || commitInFlightRef.current || !validationResult?.validation_token) return;
    commitInFlightRef.current = true;
    try {
      await commitImport({ validation_token: validationResult.validation_token });
    } catch {
      // Handled via onCommitError
    } finally {
      commitInFlightRef.current = false;
    }
  }, [isCommitting, validationResult, commitImport]);

  const handleReset = useCallback(() => {
    validationSeqRef.current += 1;
    setSelectedFile(null);
    setValidationResult(null);
    setCommitResult(null);
    resetAll();
    setCurrentStep(1);
  }, [resetAll]);

  return (
    <div className="space-y-5" data-testid="asset-import-wizard">
      {/* ── Progress Stepper (matches LocationImportWizard) ───────────────────── */}
      <div className="rounded-xl border border-border bg-card px-5 py-4 shadow-card">
        <SetupStepper steps={WIZARD_STEPS} currentStep={currentStep} />
      </div>

      {/* ── Active Step Body ──────────────────────────────────────────────────── */}
      <div className="animate-fade-in-fast">
        {currentStep === 1 && (
          <AssetImportStepUpload
            selectedFile={selectedFile}
            onFileSelect={handleFileSelect}
            onContinue={handleStartValidation}
            onDownloadTemplate={downloadTemplate}
            downloadingKey={downloadingKey}
            downloadError={downloadError}
            isValidating={isValidating}
          />
        )}

        {currentStep === 2 && (
          <AssetImportStepValidate
            validationResult={validationResult}
            isValidating={isValidating}
            validationError={validateError}
            onProceedToCommit={handleProceedToCommit}
            onBackToUpload={handleReplaceFile}
            onRevalidate={handleRevalidate}
          />
        )}

        {currentStep === 3 && selectedFile && validationResult && (
          <AssetImportStepCommit
            selectedFile={selectedFile}
            validationResult={validationResult}
            commitResult={commitResult}
            isCommitting={isCommitting}
            commitError={commitError}
            onCommit={handleExecuteCommit}
            onBackToValidate={() => {
              resetCommitError();
              setCurrentStep(2);
            }}
            onReplaceFile={handleReplaceFile}
            onReset={handleReset}
          />
        )}
      </div>
    </div>
  );
};
