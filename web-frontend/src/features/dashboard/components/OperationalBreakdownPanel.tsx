import { useState } from 'react';
import { AlertTriangle, BarChart3, CheckCircle2, ClipboardList, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';

import { WorkOrderStatusBadge } from '@/features/work-orders/components/WorkOrderStatusBadge';
import { formatDateTime, getPriorityBadgeClass } from '@/features/work-orders/utils/workOrderStatus';
import { cn } from '@/lib/utils';
import type { OperationsDashboardData } from '../hooks/useDashboardData';

type BreakdownTab = 'METRICS' | 'URGENT_WO' | 'VERIFICATION' | 'ATTENTION_ASSETS';

interface OperationalBreakdownPanelProps {
  ops: OperationsDashboardData;
  defaultTab?: BreakdownTab;
  showAssetsTab?: boolean;
  showVerificationTab?: boolean;
}

interface HorizontalBarRowProps {
  label: string;
  count: number;
  maxCount: number;
  barClass: string;
}

function HorizontalBarRow({ label, count, maxCount, barClass }: HorizontalBarRowProps) {
  const pct = maxCount > 0 ? Math.round((count / maxCount) * 100) : 0;
  return (
    <div className="space-y-1" title={`${label}: ${count} (${pct}% of peak)`}>
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className="font-mono font-semibold tabular-nums text-foreground">{count}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted/70">
        <div
          className={cn('h-full rounded-full transition-all', barClass)}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function OperationalBreakdownPanel({
  ops,
  defaultTab = 'METRICS',
  showAssetsTab = true,
  showVerificationTab = false,
}: OperationalBreakdownPanelProps) {
  const [activeTab, setActiveTab] = useState<BreakdownTab>(defaultTab);
  const startOfTodayMs = new Date().setHours(0, 0, 0, 0);

  const wo = ops.workOrders;
  const assetSummary = ops.assetSummary;

  const woPriorityMax = Math.max(
    1,
    wo.criticalPriority,
    wo.highPriority,
    wo.mediumPriority,
    wo.lowPriority
  );

  const critDist = assetSummary?.criticality_distribution;
  const assetCritMax = Math.max(
    1,
    critDist?.CRITICAL ?? 0,
    critDist?.HIGH ?? 0,
    critDist?.MEDIUM ?? 0,
    critDist?.LOW ?? 0
  );

  const tabs: { id: BreakdownTab; label: string; visible: boolean }[] = [
    { id: 'METRICS', label: 'Priority & Criticality', visible: true },
    { id: 'URGENT_WO', label: 'Urgent Work Orders', visible: ops.canReadWorkOrders },
    {
      id: 'VERIFICATION',
      label: 'Needs Verification',
      visible: showVerificationTab && ops.canReadWorkOrders,
    },
    {
      id: 'ATTENTION_ASSETS',
      label: 'Assets Attention',
      visible: showAssetsTab && ops.canReadAssets,
    },
  ];

  return (
    <div className="rounded-lg border border-foreground/25 dark:border-border bg-card p-5 shadow-card-hover dark:shadow-card">
      {/* Header + Segmented Toggle */}
      <div className="flex flex-col gap-3 border-b border-border/60 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40 text-muted-foreground">
            <BarChart3 className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-foreground">Operational Stats</h3>
            <p className="text-xs text-muted-foreground">
              Work order priority &amp; trigger mix, asset criticality, and open items needing action
            </p>
          </div>
        </div>

        <div
          className="inline-flex flex-wrap rounded-lg border border-border bg-muted/40 p-1"
          role="tablist"
          aria-label="Operational breakdown view"
        >
          {tabs
            .filter((t) => t.visible)
            .map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  activeTab === tab.id
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {tab.label}
              </button>
            ))}
        </div>
      </div>

      {/* Tab Body */}
      <div className="mt-4">
        {activeTab === 'METRICS' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {ops.canReadWorkOrders && (
              <div className="space-y-3 rounded-lg border border-border/60 bg-muted/15 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <ClipboardList className="h-3.5 w-3.5 text-primary" />
                    <span>Active Work Orders by Priority</span>
                  </div>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    PM: {wo.pmOrigin} · Corrective: {wo.correctiveOrigin}
                  </span>
                </div>

                <div className="space-y-2.5 pt-1">
                  <HorizontalBarRow
                    label="Critical"
                    count={wo.criticalPriority}
                    maxCount={woPriorityMax}
                    barClass="bg-destructive"
                  />
                  <HorizontalBarRow
                    label="High"
                    count={wo.highPriority}
                    maxCount={woPriorityMax}
                    barClass="bg-warning"
                  />
                  <HorizontalBarRow
                    label="Medium"
                    count={wo.mediumPriority}
                    maxCount={woPriorityMax}
                    barClass="bg-accent"
                  />
                  <HorizontalBarRow
                    label="Low"
                    count={wo.lowPriority}
                    maxCount={woPriorityMax}
                    barClass="bg-muted-foreground/50"
                  />
                </div>
              </div>
            )}

            {showAssetsTab && ops.canReadAssets && (
              <div className="space-y-3 rounded-lg border border-border/60 bg-muted/15 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    <Wrench className="h-3.5 w-3.5 text-warning" />
                    <span>Assets by Criticality</span>
                  </div>
                  <Link
                    to="/locations/isometric"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Open Floor View →
                  </Link>
                </div>

                <div className="space-y-2.5 pt-1">
                  <HorizontalBarRow
                    label="Critical"
                    count={critDist?.CRITICAL ?? 0}
                    maxCount={assetCritMax}
                    barClass="bg-destructive"
                  />
                  <HorizontalBarRow
                    label="High"
                    count={critDist?.HIGH ?? 0}
                    maxCount={assetCritMax}
                    barClass="bg-warning"
                  />
                  <HorizontalBarRow
                    label="Medium"
                    count={critDist?.MEDIUM ?? 0}
                    maxCount={assetCritMax}
                    barClass="bg-accent"
                  />
                  <HorizontalBarRow
                    label="Low"
                    count={critDist?.LOW ?? 0}
                    maxCount={assetCritMax}
                    barClass="bg-muted-foreground/50"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {(activeTab === 'URGENT_WO' || activeTab === 'VERIFICATION') &&
          (() => {
            const rows =
              activeTab === 'VERIFICATION' ? ops.verificationQueue : ops.urgentWorkOrders;
            const emptyMsg =
              activeTab === 'VERIFICATION'
                ? 'No completed work orders waiting for verification.'
                : 'No open or overdue work orders right now.';
            return (
              <div>
                {rows.length === 0 ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4 text-success" />
                    <span>{emptyMsg}</span>
                  </div>
                ) : (
                  <div className="divide-y divide-border/50">
                    {rows.map((item) => {
                      const isOverdue =
                        Boolean(item.due_at) &&
                        !['COMPLETED', 'VERIFIED', 'CLOSED', 'CANCELLED'].includes(item.status) &&
                        new Date(item.due_at!).getTime() < startOfTodayMs;

                      return (
                        <Link
                          key={item.id}
                          to={`/work-orders/${item.id}`}
                          className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs transition-colors hover:bg-muted/30"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-primary">
                                {item.work_order_number}
                              </span>
                              <span
                                className={cn(
                                  'inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                                  getPriorityBadgeClass(item.priority)
                                )}
                              >
                                {item.priority}
                              </span>
                              <WorkOrderStatusBadge status={item.status} />
                              <span className="truncate font-medium text-foreground">
                                {item.title}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              {item.asset_code
                                ? `${item.asset_code} — ${item.asset_name ?? ''}`
                                : 'No asset'}
                              {item.assignee_name ? ` · ${item.assignee_name}` : ' · Unassigned'}
                            </div>
                          </div>

                          <div className="shrink-0 font-mono text-[11px] tabular-nums">
                            {item.due_at ? (
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1',
                                  isOverdue
                                    ? 'font-semibold text-destructive'
                                    : 'text-muted-foreground'
                                )}
                              >
                                {isOverdue && <AlertTriangle className="h-3 w-3" />}
                                {formatDateTime(item.due_at)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">No due date</span>
                            )}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

        {activeTab === 'ATTENTION_ASSETS' && (
          <div>
            {ops.attentionAssets.length === 0 ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <span>All registered assets are actively running.</span>
              </div>
            ) : (
              <div className="divide-y divide-border/50">
                {ops.attentionAssets.map((asset) => {
                  const isMaint = asset.status === 'UNDER_MAINTENANCE';
                  return (
                    <Link
                      key={asset.id}
                      to={`/assets/${asset.id}`}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs transition-colors hover:bg-muted/30"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-primary">
                            {asset.asset_code}
                          </span>
                          <span className="truncate font-medium text-foreground">{asset.name}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          {asset.location ? asset.location.name : 'Unassigned location'}
                          {asset.criticality_rating ? ` · ${asset.criticality_rating}` : ''}
                        </div>
                      </div>
                      <span
                        className={cn(
                          'rounded border px-2 py-0.5 font-mono text-[10px] font-semibold',
                          isMaint
                            ? 'border-warning/30 bg-warning/10 text-warning'
                            : 'border-border bg-muted text-muted-foreground'
                        )}
                      >
                        {isMaint ? 'UNDER MAINTENANCE' : asset.status}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
