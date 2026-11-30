/**
 * LocationImportWizard Component.
 * Orchestrates the three-step bulk import workflow:
 * Step 1: Upload & Template Selection
 * Step 2: Backend Dry-Run Validation & Diagnostics
 * Step 3: Atomic Commit with Cryptographic Token & Replay Protection
 */

import React, { useState, useCallback } from 'react';
import { SetupStepper, type SetupStepperStep } from '@/components/ui/SetupStepper';
import { useLocationImportMutation } from '@/features/locations/hooks/useLocationImportMutation';
import { ImportStepUpload } from './ImportStepUpload';
import { ImportStepValidate } from './ImportStepValidate';
import { ImportStepCommit } from './ImportStepCommit';
import type {
  ImportDryRunResponse,
  ImportCommitResponse,
} from '@/features/locations/types/location.types';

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
    description: 'Persistence with single-use token',
  },
];

export const LocationImportWizard: React.FC = () => {
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Strictly in-memory ephemeral validation & commit responses (never persisted to storage)
  const [dryRunResult, setDryRunResult] = useState<ImportDryRunResponse | null>(null);
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);

  const {
    downloadTemplate,
    isDownloadingTemplate,
    downloadError,
    validateMutation,
    commitMutation,
  } = useLocationImportMutation({
    onValidateSuccess: (data) => {
      setDryRunResult(data);
    },
    onCommitSuccess: (data) => {
      setCommitResult(data);
      // Hardening Condition 2: Clear validation token from component state immediately upon success
      // while preserving commit summary results so the final success screen remains visible.
      setDryRunResult((prev) => (prev ? { ...prev, validation_token: null, can_commit: false } : null));
    },
    onCommitError: () => {
      // Hardening Condition 1: Ambiguous failure, network drop, timeout, or rejection immediately
      // invalidates the validation token in component state, preventing repeat attempts with that token.
      setDryRunResult((prev) => (prev ? { ...prev, validation_token: null, can_commit: false } : null));
    },
  });

  // Handler for selecting/replacing file
  const handleFileSelect = useCallback((file: File | null) => {
    setSelectedFile(file);
    // Safe token lifecycle: clearing file completely resets dry-run results and any cached tokens
    setDryRunResult(null);
    setCommitResult(null);
    validateMutation.reset();
    commitMutation.reset();
  }, [validateMutation, commitMutation]);

  // Transition from Step 1 -> Step 2
  const handleStartValidation = useCallback(async () => {
    if (!selectedFile) return;
    setCurrentStep(2);
    setDryRunResult(null);
    setCommitResult(null);
    try {
      await validateMutation.mutateAsync(selectedFile);
    } catch {
      // Handled in validateMutation error state
    }
  }, [selectedFile, validateMutation]);

  // Re-run validation for the same file
  const handleRevalidate = useCallback(async () => {
    if (!selectedFile) return;
    setCurrentStep(2);
    setDryRunResult(null);
    setCommitResult(null);
    commitMutation.reset();
    try {
      await validateMutation.mutateAsync(selectedFile);
    } catch {
      // Handled in validateMutation error state
    }
  }, [selectedFile, validateMutation, commitMutation]);

  // Transition from Step 2 -> Step 3
  const handleProceedToCommit = useCallback(() => {
    if (dryRunResult?.can_commit && dryRunResult.validation_token) {
      setCurrentStep(3);
    }
  }, [dryRunResult]);

  // Execute commit in Step 3
  const handleExecuteCommit = useCallback(async () => {
    if (!selectedFile || !dryRunResult?.validation_token) return;
    try {
      await commitMutation.mutateAsync({
        file: selectedFile,
        validationToken: dryRunResult.validation_token,
      });
    } catch {
      // Hardening Condition 1: Guarantee token invalidation on catch
      setDryRunResult((prev) => (prev ? { ...prev, validation_token: null, can_commit: false } : null));
    }
  }, [selectedFile, dryRunResult, commitMutation]);

  // Reset wizard completely to import another file
  const handleReset = useCallback(() => {
    setSelectedFile(null);
    setDryRunResult(null);
    setCommitResult(null);
    validateMutation.reset();
    commitMutation.reset();
    setCurrentStep(1);
  }, [validateMutation, commitMutation]);

  return (
    <div className="space-y-5" data-testid="location-import-wizard">
      {/* ── Progress Stepper ──────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-border bg-card px-5 py-4 shadow-card">
        <SetupStepper steps={WIZARD_STEPS} currentStep={currentStep} />
      </div>

      {/* ── Active Step Body ──────────────────────────────────────────────────── */}
      <div className="animate-fade-in-fast">
        {currentStep === 1 && (
          <ImportStepUpload
            selectedFile={selectedFile}
            onFileSelect={handleFileSelect}
            onContinue={handleStartValidation}
            onDownloadTemplate={downloadTemplate}
            isDownloadingTemplate={isDownloadingTemplate}
            downloadError={downloadError}
          />
        )}

        {currentStep === 2 && (
          <ImportStepValidate
            dryRunResult={dryRunResult}
            isValidating={validateMutation.isPending}
            validationError={validateMutation.error}
            onProceedToCommit={handleProceedToCommit}
            onBackToUpload={() => setCurrentStep(1)}
            onRevalidate={handleRevalidate}
          />
        )}

        {currentStep === 3 && selectedFile && dryRunResult && (
          <ImportStepCommit
            selectedFile={selectedFile}
            dryRunResult={dryRunResult}
            commitResult={commitResult}
            isCommitting={commitMutation.isPending}
            commitError={commitMutation.error}
            onCommit={handleExecuteCommit}
            onBackToValidate={() => setCurrentStep(2)}
            onRevalidate={handleRevalidate}
            onReset={handleReset}
          />
        )}
      </div>
    </div>
  );
};
