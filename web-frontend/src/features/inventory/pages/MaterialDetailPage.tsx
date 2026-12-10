/**
 * MaterialDetailPage — Orchestrator for Material Details (/inventory/:materialId).
 * Tabs: Overview, Stock, Transactions, Compatible Assets, Documents, History.
 */

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  Edit3,
  FileText,
  History,
  Info,
  Package,
  Power,
  ReceiptText,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { MaterialOverviewTab } from '@/features/inventory/components/details/MaterialOverviewTab';
import {
  MaterialCompatibleAssetsTab,
  MaterialDocumentsTab,
  MaterialHistoryTab,
} from '@/features/inventory/components/details/MaterialRelationshipsTabs';
import {
  MaterialStockTab,
  MaterialTransactionsTab,
} from '@/features/inventory/components/details/MaterialStockAndLedgerTabs';
import { StockStatusBadge } from '@/features/inventory/components/StockStatusBadge';
import {
  useActivateMaterialMutation,
  useDeactivateMaterialMutation,
} from '@/features/inventory/hooks/useInventoryMutations';
import { useMaterialDetailQuery } from '@/features/inventory/hooks/useInventoryQueries';
import { extractInventoryApiError } from '@/features/inventory/utils/inventory.utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

type MaterialDetailTab =
  | 'overview'
  | 'stock'
  | 'transactions'
  | 'compatible-assets'
  | 'documents'
  | 'history';

export function MaterialDetailPage() {
  const { materialId } = useParams<{ materialId: string }>();
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();

  const canUpdate = hasPermission('inventory.materials.update');
  const canActivate = hasPermission('inventory.materials.activate');
  const canDeactivate = hasPermission('inventory.materials.deactivate');
  const canViewStock = hasPermission('inventory.stock.view');
  const canViewTransactions = hasPermission('inventory.transactions.view');

  const [activeTab, setActiveTab] = useState<MaterialDetailTab>('overview');
  const [toggleDialogOpen, setToggleDialogOpen] = useState(false);

  const detailQuery = useMaterialDetailQuery(materialId);
  const activateMutation = useActivateMaterialMutation();
  const deactivateMutation = useDeactivateMaterialMutation();

  const material = detailQuery.data;

  const handleConfirmToggleActive = async () => {
    if (!material) return;
    try {
      if (material.is_active) {
        await deactivateMutation.mutateAsync(material.id);
        toast.success(`Material ${material.material_code} deactivated.`);
      } else {
        await activateMutation.mutateAsync(material.id);
        toast.success(`Material ${material.material_code} activated.`);
      }
      setToggleDialogOpen(false);
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const tabs: Array<{
    key: MaterialDetailTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    visible: boolean;
  }> = [
    { key: 'overview', label: 'Overview', icon: Info, visible: true },
    { key: 'stock', label: 'Stock', icon: Package, visible: canViewStock },
    {
      key: 'transactions',
      label: 'Transactions',
      icon: ReceiptText,
      visible: canViewTransactions,
    },
    { key: 'compatible-assets', label: 'Compatible Assets', icon: Wrench, visible: true },
    { key: 'documents', label: 'Documents', icon: FileText, visible: true },
    { key: 'history', label: 'History', icon: History, visible: true },
  ];

  return (
    <SubPageContainer
      data-testid="material-detail-page"
      className="w-full"
      header={{
        backTo: '/inventory',
        backLabel: 'Back to Parts Inventory',
        backTestId: 'back-to-inventory-detail-btn',
        title: material ? material.material_name : 'Material Details',
        subtitle: material
          ? `Material Code: ${material.material_code} · ${material.category.name}`
          : 'Material specifications, global stock, transactions, and relationships',
      }}
    >
      {detailQuery.isLoading && (
        <div className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card">
          <div className="h-6 w-48 animate-pulse rounded bg-muted/70" />
          <div className="h-40 animate-pulse rounded bg-muted/50" />
        </div>
      )}

      {detailQuery.isError && (
        <div className="space-y-3 rounded-lg border border-border bg-card p-6 shadow-card">
          <Alert type="error" title="Unable to load material">
            {extractInventoryApiError(detailQuery.error)}
          </Alert>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void detailQuery.refetch()}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          >
            Retry
          </Button>
        </div>
      )}

      {material && (
        <div className="space-y-5">
          {/* Header Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4 shadow-card">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="rounded border border-primary/30 bg-primary/10 px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-primary"
                data-testid="detail-material-code"
              >
                {material.material_code}
              </span>
              <StockStatusBadge status={material.stock_status} size="md" />
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${
                  material.is_active
                    ? 'border-success/30 bg-success/10 text-success'
                    : 'border-border bg-muted text-muted-foreground'
                }`}
              >
                {material.is_active ? 'Active' : 'Inactive'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canUpdate && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(`/inventory/${encodeURIComponent(material.material_code)}/edit`)}
                  leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                  data-testid="detail-edit-material-btn"
                >
                  Edit Material
                </Button>
              )}

              {material.is_active && canDeactivate && (
                <Button
                  type="button"
                  variant="warning"
                  size="sm"
                  onClick={() => setToggleDialogOpen(true)}
                  leftIcon={<Power className="h-3.5 w-3.5" />}
                  data-testid="detail-deactivate-material-btn"
                >
                  Deactivate
                </Button>
              )}

              {!material.is_active && canActivate && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setToggleDialogOpen(true)}
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  data-testid="detail-activate-material-btn"
                >
                  Activate
                </Button>
              )}
            </div>
          </div>

          {/* 6-Tab Navigation */}
          <div
            role="tablist"
            aria-label="Material detail sections"
            className="flex gap-1 overflow-x-auto border-b border-border pb-px"
          >
            {tabs
              .filter((t) => t.visible)
              .map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.key)}
                    data-testid={`material-tab-btn-${tab.key}`}
                    className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                      isActive
                        ? 'border-primary text-primary'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
          </div>

          {/* Active Tab Content */}
          {activeTab === 'overview' && <MaterialOverviewTab material={material} />}
          {activeTab === 'stock' && <MaterialStockTab material={material} />}
          {activeTab === 'transactions' && <MaterialTransactionsTab materialId={material.id} />}
          {activeTab === 'compatible-assets' && (
            <MaterialCompatibleAssetsTab materialId={material.id} />
          )}
          {activeTab === 'documents' && <MaterialDocumentsTab materialId={material.id} />}
          {activeTab === 'history' && <MaterialHistoryTab materialId={material.id} />}

          <ConfirmDialog
            isOpen={toggleDialogOpen}
            onClose={() => setToggleDialogOpen(false)}
            onConfirm={handleConfirmToggleActive}
            variant={material.is_active ? 'warning' : 'primary'}
            title={
              material.is_active
                ? `Deactivate ${material.material_code}?`
                : `Activate ${material.material_code}?`
            }
            description={
              material.is_active
                ? 'Deactivated materials preserve all history and stock balances but cannot accept new stock movements.'
                : 'Re-activating allows stock operations to resume for this material.'
            }
            confirmText={material.is_active ? 'Deactivate' : 'Activate'}
            isLoading={activateMutation.isPending || deactivateMutation.isPending}
            data-testid="confirm-material-toggle-dialog"
          />
        </div>
      )}
    </SubPageContainer>
  );
}
