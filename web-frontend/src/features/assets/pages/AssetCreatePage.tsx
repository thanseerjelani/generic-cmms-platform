/**
 * AssetCreatePage — Orchestrator for single-page Asset registration (/assets/new).
 * Coordinates:
 * - Immediate creation of Asset record (backend generates canonical Asset Code).
 * - Staged document uploads and attachments executed post-creation.
 * - Resilient partial failure handling with dedicated retry mechanism (never recreates asset).
 */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import { assetKeys } from '@/features/assets/api/assets.keys';
import { assetsApi } from '@/features/assets/api/assets.api';
import { AssetForm } from '@/features/assets/components/form/AssetForm';
import { useCreateAssetMutation } from '@/features/assets/hooks/useAssetMutations';
import {
  buildCreateAssetPayload,
  type AssetFormValues,
} from '@/features/assets/schemas/asset-form.schema';
import { extractApiErrorMessage } from '@/features/assets/utils/asset-view.utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type { AssetDetail, StagedDocument } from '@/features/assets/types/asset.types';

interface FailedStagedDoc {
  id: string;
  name: string;
  error: string;
  doc: StagedDocument;
}

export function AssetCreatePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuthStore();
  const canUpdateAsset = hasPermission('assets.update');

  const createMutation = useCreateAssetMutation();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdAsset, setCreatedAsset] = useState<AssetDetail | null>(null);

  // Staged document execution and partial failure state
  const [isProcessingDocs, setIsProcessingDocs] = useState(false);
  const [failedDocs, setFailedDocs] = useState<FailedStagedDoc[]>([]);
  const [successfulDocCount, setSuccessfulDocCount] = useState(0);

  const executeStagedDocs = async (
    targetAssetId: string,
    docsToUpload: StagedDocument[]
  ): Promise<FailedStagedDoc[]> => {
    const failed: FailedStagedDoc[] = [];
    let successCount = 0;

    for (const doc of docsToUpload) {
      try {
        if (doc.kind === 'device') {
          await assetsApi.uploadAssetDocument(targetAssetId, doc.file, doc.category, doc.caption);
        } else {
          await assetsApi.attachExistingDocument(targetAssetId, {
            file_object_id: doc.fileObjectId,
            category: doc.category,
            caption: doc.caption,
          });
        }
        successCount += 1;
      } catch (err: unknown) {
        failed.push({
          id: doc.id,
          name: doc.fileName,
          error: extractApiErrorMessage(err),
          doc,
        });
      }
    }

    setSuccessfulDocCount((prev) => prev + successCount);
    void queryClient.invalidateQueries({ queryKey: assetKeys.documents(targetAssetId) });
    return failed;
  };

  const handleCreateSubmit = async (values: AssetFormValues, stagedDocs: StagedDocument[] = []) => {
    setSubmitError(null);
    setFailedDocs([]);
    setSuccessfulDocCount(0);

    let created: AssetDetail;
    try {
      const payload = buildCreateAssetPayload(values);
      created = await createMutation.mutateAsync(payload);
      setCreatedAsset(created);
    } catch (err) {
      toast.error(extractApiErrorMessage(err));
      return;
    }

    // Asset creation succeeded. If there are staged documents, upload/attach them now.
    if (stagedDocs.length > 0) {
      setIsProcessingDocs(true);
      try {
        const failed = await executeStagedDocs(created.id, stagedDocs);
        if (failed.length === 0) {
          toast.success(
            `Asset ${created.asset_code} created with all ${stagedDocs.length} document(s) attached.`
          );
        } else {
          setFailedDocs(failed);
          toast.warning(
            `Asset ${created.asset_code} created, but ${failed.length} document(s) could not be attached.`
          );
        }
      } finally {
        setIsProcessingDocs(false);
      }
    } else {
      toast.success(`Asset ${created.asset_code} created successfully.`);
    }
  };

  const handleRetryFailedDocs = async () => {
    if (!createdAsset || failedDocs.length === 0) return;
    setIsProcessingDocs(true);
    try {
      const docsToRetry = failedDocs.map((f) => f.doc);
      const remainingFailed = await executeStagedDocs(createdAsset.id, docsToRetry);
      setFailedDocs(remainingFailed);

      if (remainingFailed.length === 0) {
        toast.success('All remaining documents uploaded and attached successfully.');
      } else {
        toast.warning(
          `${remainingFailed.length} document(s) still could not be attached. Check errors below.`
        );
      }
    } finally {
      setIsProcessingDocs(false);
    }
  };

  return (
    <SubPageContainer
      data-testid="asset-create-page"
      className="w-full"
      header={{
        backTo: '/assets',
        backLabel: 'Back to Asset Master',
        backTestId: 'back-to-assets-btn',
        title: 'Create Asset',
        subtitle: 'Register a new asset in your MaintOps organization',
      }}
    >
      {/* Post-Creation Panel (Success or Partial Document Failure) */}
      {createdAsset ? (
        <div className="space-y-4">
          <div
            className={`space-y-4 rounded-lg border bg-card p-6 shadow-card ${
              failedDocs.length > 0 ? 'border-warning/50' : 'border-success/40'
            }`}
            data-testid="asset-created-banner"
          >
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                  failedDocs.length > 0
                    ? 'border-warning/30 bg-warning/10 text-warning'
                    : 'border-success/30 bg-success/10 text-success'
                }`}
              >
                {failedDocs.length > 0 ? (
                  <AlertCircle className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="space-y-1 min-w-0">
                <h2 className="font-display text-lg font-bold text-foreground">
                  {failedDocs.length > 0
                    ? 'Asset Created (Document Attachment Incomplete)'
                    : 'Asset Created Successfully'}
                </h2>
                <p className="text-sm text-muted-foreground">
                  Registered <strong>{createdAsset.name}</strong> with backend-generated Asset Code:
                </p>
                <div className="pt-1">
                  <span
                    className="inline-flex items-center rounded-md border border-primary/30 bg-primary/10 px-3 py-1 font-mono text-base font-bold tabular-nums text-primary"
                    data-testid="created-asset-code"
                  >
                    {createdAsset.asset_code}
                  </span>
                </div>
              </div>
            </div>

            {/* Document processing spinner during initial post-creation upload */}
            {isProcessingDocs && (
              <div
                className="flex items-center gap-2 rounded-md bg-muted/30 p-3 text-xs text-muted-foreground"
                data-testid="docs-processing-indicator"
              >
                <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                <span>Uploading and associating staged documents with {createdAsset.asset_code}...</span>
              </div>
            )}

            {/* Success summary when docs attached */}
            {!isProcessingDocs && successfulDocCount > 0 && (
              <div className="text-xs text-success font-medium flex items-center gap-1.5 pt-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>
                  {successfulDocCount} document attachment(s) linked to this asset successfully.
                </span>
              </div>
            )}

            {/* Partial Failure Warning & Detailed Error List */}
            {!isProcessingDocs && failedDocs.length > 0 && (
              <div className="space-y-3 border-t border-border pt-4" data-testid="doc-partial-failure-panel">
                <Alert
                  type="warning"
                  title="Some documents could not be attached"
                >
                  The asset has been created and saved, but {failedDocs.length} document attachment(s) failed. You can retry attaching them below without recreating the asset.
                </Alert>

                <div className="divide-y divide-border rounded-md border border-border bg-muted/20">
                  {failedDocs.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                      data-testid={`failed-doc-item-${item.id}`}
                    >
                      <div className="font-medium text-foreground truncate">{item.name}</div>
                      <div className="font-mono text-destructive">{item.error}</div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                    onClick={handleRetryFailedDocs}
                    isLoading={isProcessingDocs}
                    data-testid="retry-failed-docs-btn"
                  >
                    Retry Failed Documents
                  </Button>
                </div>
              </div>
            )}

            {/* Post-Creation Action Toolbar */}
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
              <Button
                type="button"
                variant={failedDocs.length > 0 ? 'secondary' : 'primary'}
                size="sm"
                onClick={() => navigate('/assets')}
                data-testid="post-create-back-btn"
              >
                Return to Asset Master
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
                onClick={() => navigate(`/assets/${encodeURIComponent(createdAsset.asset_code)}`)}
                data-testid="post-create-view-details-btn"
              >
                View Asset Details
              </Button>

              {canUpdateAsset && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => navigate(`/assets/${encodeURIComponent(createdAsset.asset_code)}/edit`)}
                  data-testid="post-create-edit-btn"
                >
                  Edit Asset
                </Button>
              )}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setCreatedAsset(null);
                  setSubmitError(null);
                  setFailedDocs([]);
                  setSuccessfulDocCount(0);
                }}
                data-testid="post-create-another-btn"
              >
                Create Another Asset
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <AssetForm
          mode="create"
          isSubmitting={createMutation.isPending || isProcessingDocs}
          submitError={submitError}
          onSubmitForm={handleCreateSubmit}
          onCancel={() => navigate('/assets')}
        />
      )}
    </SubPageContainer>
  );
}
