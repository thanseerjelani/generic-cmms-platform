import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, ClipboardList, PackageX, RotateCcw } from 'lucide-react';
import type {
  InventorySummary,
  MaterialListItem,
  StockRequest,
  ToolIssue,
} from '@/features/inventory/types/inventory.types';
import { formatQuantity } from '@/features/inventory/utils/inventory.utils';

export interface InventoryAnalyticsTabProps {
  summary?: InventorySummary;
  materials: MaterialListItem[];
  requests: StockRequest[];
  toolIssues: ToolIssue[];
  isLoading?: boolean;
}

type Slice = { label: string; value: number; color: string };

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function yearFromIso(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const year = Number(iso.slice(0, 4));
  return Number.isFinite(year) ? year : null;
}

function monthIndexFromIso(iso: string | null | undefined): number | null {
  if (!iso || iso.length < 7) return null;
  const month = Number(iso.slice(5, 7));
  if (!Number.isFinite(month) || month < 1 || month > 12) return null;
  return month - 1;
}

function DonutChart({ slices, title, chartKey }: { slices: Slice[]; title: string; chartKey: string }) {
  const totalValue = slices.reduce((sum, s) => sum + s.value, 0);
  const total = totalValue || 1;
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="rounded-lg border border-border bg-card p-4 shadow-card"
      data-testid={`analytics-${title}`}
    >
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <div className="mt-3 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <svg viewBox="0 0 120 120" className="h-36 w-36 shrink-0">
          <circle cx="60" cy="60" r={radius} fill="none" stroke="hsl(var(--muted))" strokeWidth="16" />
          {slices.map((slice, index) => {
            const length = (slice.value / total) * circumference;
            const currentOffset = offset;
            offset += length;
            return (
              <motion.circle
                key={`${chartKey}-${slice.label}`}
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth="16"
                strokeDashoffset={-currentOffset}
                transform="rotate(-90 60 60)"
                initial={{ strokeDasharray: `0 ${circumference}`, opacity: 0.35 }}
                animate={{
                  strokeDasharray: `${length} ${circumference - length}`,
                  opacity: 1,
                }}
                transition={{ duration: 0.7, delay: index * 0.08, ease: 'easeOut' }}
              />
            );
          })}
          <text
            x="60"
            y="58"
            textAnchor="middle"
            className="fill-foreground text-[14px] font-semibold"
          >
            {totalValue}
          </text>
          <text x="60" y="74" textAnchor="middle" className="fill-muted-foreground text-[9px]">
            total
          </text>
        </svg>
        <ul className="w-full space-y-1.5 text-xs">
          {slices.map((slice, index) => (
            <motion.li
              key={`${chartKey}-legend-${slice.label}`}
              className="flex items-center justify-between gap-2"
              initial={{ opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.15 + index * 0.05 }}
            >
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: slice.color }} />
                {slice.label}
              </span>
              <span className="font-semibold tabular-nums text-foreground">{slice.value}</span>
            </motion.li>
          ))}
        </ul>
      </div>
    </motion.div>
  );
}

function BarList({
  title,
  rows,
  emptyLabel,
  chartKey,
}: {
  title: string;
  rows: { label: string; value: number; hint?: string }[];
  emptyLabel: string;
  chartKey: string;
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut', delay: 0.05 }}
      className="rounded-lg border border-border bg-card p-4 shadow-card"
      data-testid={`analytics-${title}`}
    >
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-6 text-center text-sm text-muted-foreground">{emptyLabel}</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row, index) => (
            <li key={`${chartKey}-${row.label}`}>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-foreground">{row.label}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {formatQuantity(row.value)}
                  {row.hint ? ` · ${row.hint}` : ''}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <motion.div
                  className="h-full rounded-full bg-primary"
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(6, (row.value / max) * 100)}%` }}
                  transition={{ duration: 0.55, delay: index * 0.06, ease: 'easeOut' }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </motion.div>
  );
}

function MonthStackChart({
  title,
  months,
  chartKey,
}: {
  title: string;
  months: { label: string; approved: number; collected: number; defects: number }[];
  chartKey: string;
}) {
  const max = Math.max(...months.map((m) => m.approved + m.collected + m.defects), 1);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut', delay: 0.1 }}
      className="rounded-lg border border-border bg-card p-4 shadow-card"
      data-testid={`analytics-${title}`}
    >
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-sky-500" /> Approved issues
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-emerald-500" /> Collected returns
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-amber-500" /> Accepted defects
        </span>
      </div>
      <div className="mt-4 flex h-48 items-end gap-1.5 sm:gap-2">
        {months.map((month, index) => {
          const total = month.approved + month.collected + month.defects;
          const heightPct = total === 0 ? 0 : (total / max) * 100;
          return (
            <div key={`${chartKey}-${month.label}`} className="flex flex-1 flex-col items-center gap-1">
              <div className="flex h-40 w-full items-end justify-center">
                <motion.div
                  className="flex w-full max-w-[28px] flex-col-reverse overflow-hidden rounded-t-sm"
                  title={`Approved ${month.approved}, Collected ${month.collected}, Defects ${month.defects}`}
                  initial={{ height: 0 }}
                  animate={{ height: `${Math.max(heightPct, total > 0 ? 8 : 0)}%` }}
                  transition={{ duration: 0.55, delay: index * 0.04, ease: 'easeOut' }}
                >
                  {month.approved > 0 && (
                    <div
                      className="w-full bg-sky-500"
                      style={{ height: `${(month.approved / total) * 100}%` }}
                    />
                  )}
                  {month.collected > 0 && (
                    <div
                      className="w-full bg-emerald-500"
                      style={{ height: `${(month.collected / total) * 100}%` }}
                    />
                  )}
                  {month.defects > 0 && (
                    <div
                      className="w-full bg-amber-500"
                      style={{ height: `${(month.defects / total) * 100}%` }}
                    />
                  )}
                </motion.div>
              </div>
              <span className="text-[10px] text-muted-foreground">{month.label}</span>
            </div>
          );
        })}
      </div>
    </motion.div>
  );
}

export function InventoryAnalyticsTab({
  summary,
  materials,
  requests,
  toolIssues,
  isLoading = false,
}: InventoryAnalyticsTabProps) {
  const currentYear = new Date().getFullYear();
  const yearOptions = useMemo(() => {
    const years = new Set<number>([currentYear, currentYear - 1, currentYear - 2]);
    for (const req of requests) {
      const y =
        yearFromIso(req.reviewed_at) ??
        yearFromIso(req.collected_at) ??
        yearFromIso(req.created_at);
      if (y) years.add(y);
    }
    for (const issue of toolIssues) {
      const y = yearFromIso(issue.reviewed_at) ?? yearFromIso(issue.created_at);
      if (y) years.add(y);
    }
    return [...years].sort((a, b) => b - a);
  }, [requests, toolIssues, currentYear]);

  const [selectedYear, setSelectedYear] = useState(currentYear);
  const activeYear = yearOptions.includes(selectedYear) ? selectedYear : yearOptions[0] ?? currentYear;

  const yearRequests = useMemo(
    () =>
      requests.filter((req) => {
        const y =
          yearFromIso(req.reviewed_at) ??
          yearFromIso(req.collected_at) ??
          yearFromIso(req.created_at);
        return y === activeYear;
      }),
    [requests, activeYear]
  );

  const yearIssues = useMemo(
    () =>
      toolIssues.filter((issue) => {
        const y = yearFromIso(issue.reviewed_at) ?? yearFromIso(issue.created_at);
        return y === activeYear;
      }),
    [toolIssues, activeYear]
  );

  const pendingCollect = yearRequests.filter(
    (req) => Number(req.pending_return_quantity ?? 0) > 0
  ).length;
  const openIssues = yearIssues.filter((issue) => issue.status === 'PENDING').length;
  const outOfStock = summary?.out_of_stock_materials ?? 0;
  const belowMin = summary?.below_minimum_materials ?? 0;

  const stockSlices: Slice[] = useMemo(
    () => [
      { label: 'Healthy', value: summary?.healthy_materials ?? 0, color: '#10b981' },
      { label: 'Low stock', value: summary?.low_stock_materials ?? 0, color: '#f59e0b' },
      { label: 'Below minimum', value: summary?.below_minimum_materials ?? 0, color: '#f97316' },
      { label: 'Out of stock', value: summary?.out_of_stock_materials ?? 0, color: '#ef4444' },
      { label: 'Over maximum', value: summary?.over_maximum_materials ?? 0, color: '#6366f1' },
    ],
    [summary]
  );

  const issueSlices: Slice[] = useMemo(() => {
    const counts = new Map<string, number>();
    for (const issue of yearIssues) {
      const key = issue.category_label || issue.category;
      counts.set(key, (counts.get(key) ?? 0) + Number(issue.quantity || 0));
    }
    const palette = ['#f59e0b', '#3b82f6', '#8b5cf6', '#14b8a6', '#ef4444'];
    return [...counts.entries()].map(([label, value], index) => ({
      label,
      value,
      color: palette[index % palette.length],
    }));
  }, [yearIssues]);

  const belowThresholdRows = useMemo(() => {
    return materials
      .filter((item) => {
        const min = item.minimum_quantity != null ? Number(item.minimum_quantity) : null;
        const onHand = Number(item.on_hand_quantity);
        return (
          item.stock_status === 'OUT_OF_STOCK' ||
          item.stock_status === 'BELOW_MINIMUM' ||
          item.stock_status === 'LOW_STOCK' ||
          (min != null && onHand < min)
        );
      })
      .map((item) => {
        const min = item.minimum_quantity != null ? Number(item.minimum_quantity) : 0;
        const onHand = Number(item.on_hand_quantity);
        const gap = Math.max(0, min - onHand);
        return {
          label: item.material_name,
          value: gap > 0 ? gap : Math.max(1, min || 1),
          hint: `on hand ${formatQuantity(onHand)}`,
        };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [materials]);

  const monthBars = useMemo(() => {
    const buckets = MONTH_LABELS.map(() => ({ approved: 0, collected: 0, defects: 0 }));

    for (const req of requests) {
      if (
        (req.status === 'APPROVED' || req.status === 'RETURNED') &&
        yearFromIso(req.reviewed_at) === activeYear
      ) {
        const idx = monthIndexFromIso(req.reviewed_at);
        if (idx != null) buckets[idx].approved += Number(req.quantity || 0);
      }
      if (yearFromIso(req.collected_at) === activeYear) {
        const idx = monthIndexFromIso(req.collected_at);
        if (idx != null) buckets[idx].collected += Number(req.collected_quantity || 0);
      }
    }
    for (const issue of toolIssues) {
      if (issue.status !== 'ACCEPTED') continue;
      const stamp = issue.reviewed_at || issue.created_at;
      if (yearFromIso(stamp) !== activeYear) continue;
      const idx = monthIndexFromIso(stamp);
      if (idx != null) buckets[idx].defects += Number(issue.quantity || 0);
    }

    return MONTH_LABELS.map((label, index) => ({
      label,
      ...buckets[index],
    }));
  }, [requests, toolIssues, activeYear]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2" data-testid="inventory-analytics-tab">
        <div className="h-56 animate-pulse rounded-lg bg-muted/60" />
        <div className="h-56 animate-pulse rounded-lg bg-muted/60" />
        <div className="h-56 animate-pulse rounded-lg bg-muted/60" />
        <div className="h-56 animate-pulse rounded-lg bg-muted/60" />
      </div>
    );
  }

  const kpiCards = [
    {
      id: 'out-of-stock',
      label: 'Out of stock',
      value: outOfStock,
      icon: PackageX,
      tone: 'text-destructive',
      bg: 'bg-destructive/10',
    },
    {
      id: 'below-min',
      label: 'Below minimum',
      value: belowMin,
      icon: AlertTriangle,
      tone: 'text-amber-600',
      bg: 'bg-amber-500/10',
    },
    {
      id: 'open-issues',
      label: 'Open tool issues',
      value: openIssues,
      icon: ClipboardList,
      tone: 'text-primary',
      bg: 'bg-primary/10',
    },
    {
      id: 'pending-collect',
      label: 'Pending collect',
      value: pendingCollect,
      icon: RotateCcw,
      tone: 'text-sky-600',
      bg: 'bg-sky-500/10',
    },
  ];

  return (
    <div className="space-y-4" data-testid="inventory-analytics-tab">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Inventory health and yearly movement for {activeYear}.
        </p>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
          Year
          <select
            value={activeYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            aria-label="Analytics year"
            data-testid="analytics-year-select"
            className="h-9 min-w-[96px] rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {yearOptions.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <AnimatePresence mode="popLayout">
          {kpiCards.map((card, index) => (
            <motion.div
              key={`${activeYear}-${card.id}`}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.3, delay: index * 0.05 }}
              className={`rounded-lg border border-border px-4 py-3 shadow-card ${card.bg}`}
              data-testid={`analytics-kpi-${card.id}`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {card.label}
              </p>
              <div className="mt-1 flex items-center justify-between">
                <motion.span
                  key={`${activeYear}-${card.id}-${card.value}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-2xl font-semibold text-foreground"
                >
                  {card.value}
                </motion.span>
                <card.icon className={`h-5 w-5 ${card.tone}`} aria-hidden="true" />
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeYear}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.25 }}
          className="grid grid-cols-1 gap-4 lg:grid-cols-2"
        >
          <DonutChart title="Stock status mix" slices={stockSlices} chartKey={`stock-${activeYear}`} />
          <DonutChart
            title="Tool issue categories"
            chartKey={`issues-${activeYear}`}
            slices={
              issueSlices.length > 0
                ? issueSlices
                : [{ label: 'No issues', value: 0, color: '#94a3b8' }]
            }
          />
          <BarList
            title="Below-threshold materials"
            rows={belowThresholdRows}
            emptyLabel="No materials are below threshold."
            chartKey={`threshold-${activeYear}`}
          />
          <MonthStackChart
            title={`Monthly stock movement (${activeYear})`}
            months={monthBars}
            chartKey={`month-${activeYear}`}
          />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
