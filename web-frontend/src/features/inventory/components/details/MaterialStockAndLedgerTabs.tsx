/**
 * Stock Tab & Immutable Transactions Ledger Tab for Material Details (Stage I-6).
 */

import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { StockOperationModal } from '@/features/inventory/components/dialogs/StockOperationModal';
import { StockStatusBadge } from '@/features/inventory/components/StockStatusBadge';
import {
  useMaterialStockQuery,
  useMaterialTransactionsQuery,
} from '@/features/inventory/hooks/useInventoryQueries';
import {
  TRANSACTION_TYPE_LABELS,
  extractInventoryApiError,
  formatDateTime,
  formatQuantity,
} from '@/features/inventory/utils/inventory.utils';
import { useAuthStore } from '@/store/auth.store';
import type { MaterialDetail, TransactionType } from '@/features/inventory/types/inventory.types';

export interface MaterialStockTabProps {
  material: MaterialDetail;
}

export const MaterialStockTab: React.FC<MaterialStockTabProps> = ({ material }) => {
  const { hasPermission } = useAuthStore();
  const canReceive = hasPermission('inventory.stock.receive');
  const canIssue = hasPermission('inventory.stock.issue');
  const canReturn = hasPermission('inventory.stock.return');
  const canAdjust = hasPermission('inventory.stock.adjust');

  const stockQuery = useMaterialStockQuery(material.id);
  const [activeOp, setActiveOp] = useState<TransactionType | null>(null);

  const stock = stockQuery.data;
  const precision = (stock?.unit_of_measure ?? material.unit_of_measure).decimal_precision;
  const uom = stock?.unit_of_measure ?? material.unit_of_measure;
  const onHand = stock?.on_hand_quantity ?? material.on_hand_quantity;
  const stockStatus = stock?.stock_status ?? material.stock_status;

  return (
    <div className="space-y-5" data-testid="material-tab-stock">
      {stockQuery.isError && (
        <Alert type="error" title="Unable to load global stock">
          {extractInventoryApiError(stockQuery.error)}
        </Alert>
      )}

      {!material.is_active && (
        <Alert type="warning" title="Material is inactive">
          Stock operations (Receive, Issue, Return, Adjust) are disabled while this material is
          inactive. Activate the material first to post stock movements.
        </Alert>
      )}

      {/* Global Stock Balance & Threshold Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 shadow-card">
          <div className="text-xs font-medium text-muted-foreground">On-Hand Quantity</div>
          <div
            className="mt-1 font-mono text-2xl font-bold tabular-nums text-foreground"
            data-testid="stock-tab-on-hand"
          >
            {formatQuantity(onHand, precision)}
          </div>
          <div className="font-mono text-xs text-muted-foreground">{uom.code}</div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4 shadow-card">
          <div className="text-xs font-medium text-muted-foreground">Derived Status</div>
          <div className="mt-2">
            <StockStatusBadge status={stockStatus} size="md" />
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4 shadow-card">
          <div className="text-xs font-medium text-muted-foreground">Minimum Stock</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
            {formatQuantity(stock?.minimum_quantity ?? material.minimum_quantity, precision)}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4 shadow-card">
          <div className="text-xs font-medium text-muted-foreground">Maximum Stock</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
            {formatQuantity(stock?.maximum_quantity ?? material.maximum_quantity, precision)}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4 shadow-card">
          <div className="text-xs font-medium text-muted-foreground">Reorder Point</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
            {formatQuantity(stock?.reorder_point ?? material.reorder_point, precision)}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4 shadow-card">
          <div className="text-xs font-medium text-muted-foreground">Safety Stock</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-foreground">
            {formatQuantity(stock?.safety_stock ?? material.safety_stock, precision)}
          </div>
        </div>
      </div>

      {/* Stock Action Buttons */}
      <div className="rounded-lg border border-border bg-card p-5 shadow-card">
        <h3 className="font-display text-sm font-semibold text-foreground">Stock Actions</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Every stock movement updates global on-hand quantity atomically and appends an immutable
          ledger entry.
        </p>

        <div className="mt-4 flex flex-wrap gap-2.5">
          {canReceive && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!material.is_active}
              onClick={() => setActiveOp('RECEIPT')}
              leftIcon={<ArrowDownLeft className="h-4 w-4" />}
              data-testid="stock-action-receive-btn"
            >
              Receive
            </Button>
          )}
          {canIssue && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!material.is_active}
              onClick={() => setActiveOp('ISSUE')}
              leftIcon={<ArrowUpRight className="h-4 w-4" />}
              data-testid="stock-action-issue-btn"
            >
              Issue
            </Button>
          )}
          {canReturn && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!material.is_active}
              onClick={() => setActiveOp('RETURN')}
              leftIcon={<RotateCcw className="h-4 w-4" />}
              data-testid="stock-action-return-btn"
            >
              Return
            </Button>
          )}
          {canAdjust && (
            <Button
              type="button"
              variant="warning"
              size="sm"
              disabled={!material.is_active}
              onClick={() => setActiveOp('ADJUSTMENT')}
              leftIcon={<SlidersHorizontal className="h-4 w-4" />}
              data-testid="stock-action-adjust-btn"
            >
              Adjust
            </Button>
          )}
        </div>
      </div>

      {activeOp && (
        <StockOperationModal
          isOpen
          onClose={() => setActiveOp(null)}
          operation={activeOp}
          materialId={material.id}
          materialCode={material.material_code}
          materialName={material.material_name}
          onHandQuantity={onHand}
          unitOfMeasure={uom}
        />
      )}
    </div>
  );
};

export interface MaterialTransactionsTabProps {
  materialId: string;
}

export const MaterialTransactionsTab: React.FC<MaterialTransactionsTabProps> = ({ materialId }) => {
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const txQuery = useMaterialTransactionsQuery(materialId, page, pageSize);

  const items = txQuery.data?.items ?? [];
  const total = txQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4" data-testid="material-tab-transactions">
      {txQuery.isError && (
        <Alert type="error" title="Unable to load transaction ledger">
          {extractInventoryApiError(txQuery.error)}
        </Alert>
      )}

      {txQuery.isLoading ? (
        <div className="space-y-2 rounded-lg border border-border bg-card p-5">
          <div className="h-8 animate-pulse rounded bg-muted/60" />
          <div className="h-10 animate-pulse rounded bg-muted/50" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No inventory transactions have been recorded for this material yet.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-card">
            <table className="w-full min-w-[920px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-3.5 py-2.5">Transaction #</th>
                  <th className="px-3.5 py-2.5">Type</th>
                  <th className="px-3.5 py-2.5 text-right">Quantity</th>
                  <th className="px-3.5 py-2.5 text-right">Signed Delta</th>
                  <th className="px-3.5 py-2.5 text-right">Balance After</th>
                  <th className="px-3.5 py-2.5">Reason</th>
                  <th className="px-3.5 py-2.5">Reference</th>
                  <th className="px-3.5 py-2.5">Actor</th>
                  <th className="px-3.5 py-2.5">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((tx) => {
                  const precision = tx.unit_of_measure.decimal_precision;
                  const deltaNum = Number(tx.quantity_delta);
                  const isPositive = deltaNum > 0;
                  return (
                    <tr key={tx.id} data-testid={`tx-row-${tx.transaction_number}`}>
                      <td className="px-3.5 py-2.5 font-mono font-semibold tabular-nums text-foreground">
                        {tx.transaction_number}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                          {TRANSACTION_TYPE_LABELS[tx.transaction_type]}
                          {tx.adjustment_direction ? ` (${tx.adjustment_direction})` : ''}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-foreground">
                        {formatQuantity(tx.quantity, precision)} {tx.unit_of_measure.code}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          isPositive ? 'text-success' : 'text-destructive'
                        }`}
                      >
                        {isPositive ? '+' : ''}
                        {formatQuantity(tx.quantity_delta, precision)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-foreground">
                        {formatQuantity(tx.balance_after, precision)} {tx.unit_of_measure.code}
                      </td>
                      <td className="max-w-[200px] truncate px-3.5 py-2.5 text-foreground">
                        {tx.reason_text ?? tx.reason_code}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-muted-foreground">
                        {tx.reference_text ?? '—'}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-muted-foreground">
                        {tx.created_by_user_id ? tx.created_by_user_id.slice(0, 8) : 'System'}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums text-muted-foreground">
                        {formatDateTime(tx.created_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">{total} total transaction(s)</span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <span className="px-2 font-mono tabular-nums text-foreground">
                Page {page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
