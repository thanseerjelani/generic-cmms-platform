import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Filter,
  Lock,
  Minus,
  Search,
  Shield,
  ShieldAlert,
} from 'lucide-react';

import type { Permission } from '@/types/api';

export interface PermissionMatrixProps {
  permissions: Permission[];
  selectedCodes: string[];
  onChange?: (selectedCodes: string[]) => void;
  readOnly?: boolean;
  disabled?: boolean;
  className?: string;
}

function formatModuleName(code: string): string {
  const overrides: Record<string, string> = {
    RBAC: 'Access Control & RBAC',
    PM: 'Preventive Maintenance (PM)',
    ORGANIZATION: 'Organization Governance',
    WORK_ORDERS: 'Work Orders & Execution',
  };
  if (overrides[code.toUpperCase()]) {
    return overrides[code.toUpperCase()];
  }
  return code
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function PermissionMatrix({
  permissions,
  selectedCodes,
  onChange,
  readOnly = false,
  disabled = false,
  className = '',
}: PermissionMatrixProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);
  const [collapsedModules, setCollapsedModules] = useState<Record<string, boolean>>({});

  const selectedSet = useMemo(() => new Set(selectedCodes), [selectedCodes]);

  // Dynamic grouping by module_code
  const groupedModules = useMemo(() => {
    const map = new Map<string, Permission[]>();
    for (const perm of permissions) {
      const moduleKey = perm.module_code || 'GENERAL';
      if (!map.has(moduleKey)) {
        map.set(moduleKey, []);
      }
      map.get(moduleKey)!.push(perm);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [permissions]);

  // Filter permissions based on search query and showSelectedOnly
  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groupedModules
      .map(([moduleCode, perms]) => {
        const matchingPerms = perms.filter((p) => {
          const matchesQuery =
            !q ||
            p.code.toLowerCase().includes(q) ||
            p.description?.toLowerCase().includes(q) ||
            moduleCode.toLowerCase().includes(q);

          const matchesSelected = !showSelectedOnly || selectedSet.has(p.code);
          return matchesQuery && matchesSelected;
        });
        return { moduleCode, permissions: matchingPerms };
      })
      .filter((group) => group.permissions.length > 0);
  }, [groupedModules, searchQuery, showSelectedOnly, selectedSet]);

  const toggleModuleCollapse = (moduleCode: string) => {
    setCollapsedModules((prev) => ({
      ...prev,
      [moduleCode]: !prev[moduleCode],
    }));
  };

  const handleTogglePermission = (code: string, isEligible: boolean) => {
    if (readOnly || disabled) return;
    if (!isEligible) return; // Strict boundary: restricted permissions can never be toggled

    const next = new Set(selectedCodes);
    if (next.has(code)) {
      next.delete(code);
    } else {
      next.add(code);
    }
    onChange?.(Array.from(next));
  };

  const handleSelectAllInModule = (modulePerms: Permission[]) => {
    if (readOnly || disabled) return;
    const next = new Set(selectedCodes);
    // ONLY select eligible permissions — restricted permissions MUST NEVER be added
    for (const p of modulePerms) {
      if (p.assignable_to_custom_roles) {
        next.add(p.code);
      }
    }
    onChange?.(Array.from(next));
  };

  const handleClearModule = (modulePerms: Permission[]) => {
    if (readOnly || disabled) return;
    const next = new Set(selectedCodes);
    for (const p of modulePerms) {
      next.delete(p.code);
    }
    onChange?.(Array.from(next));
  };

  const toggleExpandAll = () => {
    const anyCollapsed = Object.values(collapsedModules).some(Boolean);
    if (anyCollapsed) {
      setCollapsedModules({});
    } else {
      const all: Record<string, boolean> = {};
      for (const [code] of groupedModules) {
        all[code] = true;
      }
      setCollapsedModules(all);
    }
  };

  // Metric counts
  const totalPermissions = permissions.length;
  const totalSelected = permissions.filter((p) => selectedSet.has(p.code)).length;
  const eligibleSelected = permissions.filter(
    (p) => selectedSet.has(p.code) && p.assignable_to_custom_roles,
  ).length;
  const totalEligible = permissions.filter((p) => p.assignable_to_custom_roles).length;
  const totalRestricted = permissions.filter((p) => !p.assignable_to_custom_roles).length;

  return (
    <div
      className={`rounded-xl border border-border bg-card shadow-xs overflow-hidden ${className}`}
      data-testid="permission-matrix"
    >
      {/* ── Toolbar & Metrics ──────────────────────────────────────────────── */}
      <div className="border-b border-border bg-muted/30 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <Shield className="h-4 w-4 text-primary" />
              Permission Grants
            </span>
            <span className="rounded-full bg-primary/10 border border-primary/20 px-2.5 py-0.5 font-mono text-xs font-bold text-primary">
              {totalSelected} of {totalPermissions} Selected
            </span>
            {!readOnly && (
              <span className="rounded-full bg-muted border border-border px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                {eligibleSelected} / {totalEligible} Eligible
              </span>
            )}
            <span className="flex items-center gap-1 rounded-full bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 font-mono text-[11px] text-amber-600 dark:text-amber-400">
              <Lock className="h-3 w-3" />
              {totalRestricted} Restricted
            </span>
          </div>

          <div className="flex items-center gap-2 self-stretch sm:self-auto">
            <button
              type="button"
              onClick={toggleExpandAll}
              className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded"
            >
              {Object.values(collapsedModules).some(Boolean) ? 'Expand All' : 'Collapse All'}
            </button>
          </div>
        </div>

        {/* Search & Filter Controls */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search permissions by name, code, or description..."
              className="w-full rounded-md border border-border bg-background pl-9 pr-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowSelectedOnly((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              showSelectedOnly
                ? 'border-primary bg-primary/10 text-primary font-semibold'
                : 'border-border bg-background text-muted-foreground hover:text-foreground hover:bg-muted/50'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            <span>Selected Only</span>
            {showSelectedOnly && (
              <span className="ml-1 rounded-full bg-primary text-white text-[10px] h-4 w-4 flex items-center justify-center font-mono">
                {totalSelected}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ── Grouped Permissions Accordion ─────────────────────────────────── */}
      <div className="divide-y divide-border">
        {filteredModules.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <ShieldAlert className="h-8 w-8 text-muted-foreground mx-auto stroke-1" />
            <p className="text-xs font-medium text-foreground">No permissions match your filter</p>
            <p className="text-[11px] text-muted-foreground">
              Try adjusting your search terms or toggling &apos;Selected Only&apos; off.
            </p>
          </div>
        ) : (
          filteredModules.map(({ moduleCode, permissions: modulePerms }) => {
            const isCollapsed = collapsedModules[moduleCode];
            const moduleSelectedCount = modulePerms.filter((p) => selectedSet.has(p.code)).length;
            const moduleEligiblePerms = modulePerms.filter((p) => p.assignable_to_custom_roles);
            const allEligibleSelected =
              moduleEligiblePerms.length > 0 &&
              moduleEligiblePerms.every((p) => selectedSet.has(p.code));

            return (
              <div key={moduleCode} className="group/module" data-testid={`module-${moduleCode}`}>
                {/* Module Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/15 px-4 py-2.5 hover:bg-muted/30 transition-colors">
                  <button
                    type="button"
                    onClick={() => toggleModuleCollapse(moduleCode)}
                    className="flex items-center gap-2.5 text-left font-display font-semibold text-xs text-foreground focus-visible:outline-none"
                    aria-expanded={!isCollapsed}
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-muted-foreground" />
                    )}
                    <span className="font-bold tracking-tight">{formatModuleName(moduleCode)}</span>
                    <span className="font-mono text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded uppercase">
                      {moduleCode}
                    </span>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      ({moduleSelectedCount}/{modulePerms.length} selected)
                    </span>
                  </button>

                  {/* Module Action Buttons (Disabled in read-only mode) */}
                  {!readOnly && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={disabled || allEligibleSelected || moduleEligiblePerms.length === 0}
                        onClick={() => handleSelectAllInModule(modulePerms)}
                        className="rounded px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/10 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                      >
                        Select Eligible ({moduleEligiblePerms.length})
                      </button>
                      <span className="text-border">|</span>
                      <button
                        type="button"
                        disabled={disabled || moduleSelectedCount === 0}
                        onClick={() => handleClearModule(modulePerms)}
                        className="rounded px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/10 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                {/* Module Permission Rows */}
                {!isCollapsed && (
                  <div className="divide-y divide-border/60 bg-card">
                    {modulePerms.map((perm) => {
                      const isSelected = selectedSet.has(perm.code);
                      const isEligible = perm.assignable_to_custom_roles;
                      const isRowInteractive = !readOnly && !disabled && isEligible;

                      return (
                        <div
                          key={perm.code}
                          data-testid={`permission-row-${perm.code}`}
                          onClick={() => {
                            if (isRowInteractive) {
                              handleTogglePermission(perm.code, isEligible);
                            }
                          }}
                          className={`flex items-start justify-between gap-3 px-4 py-3 transition-colors ${
                            isRowInteractive
                              ? 'cursor-pointer hover:bg-muted/30'
                              : 'cursor-default opacity-85'
                          } ${isSelected ? 'bg-primary/[0.02]' : ''}`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            {/* Checkbox / Indicator */}
                            <div className="pt-0.5 shrink-0">
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={isSelected}
                                disabled={!isRowInteractive}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleTogglePermission(perm.code, isEligible);
                                }}
                                className={`h-4.5 w-4.5 rounded border flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                  isSelected
                                    ? 'bg-primary border-primary text-white shadow-xs'
                                    : 'border-border bg-background'
                                } ${!isEligible ? 'bg-muted/70 border-muted-foreground/30 opacity-60 cursor-not-allowed' : ''}`}
                              >
                                {isSelected ? (
                                  <Check className="h-3 w-3 stroke-[2.5]" />
                                ) : !isEligible ? (
                                  <Minus className="h-2.5 w-2.5 text-muted-foreground" />
                                ) : null}
                              </button>
                            </div>

                            {/* Permission Code & Description */}
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`font-mono text-xs font-semibold ${
                                    isSelected ? 'text-primary' : 'text-foreground'
                                  }`}
                                >
                                  {perm.code}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground leading-relaxed">
                                {perm.description || 'No description provided.'}
                              </p>
                            </div>
                          </div>

                          {/* Eligibility Badge */}
                          <div className="shrink-0 flex items-center gap-1.5 pt-0.5">
                            {isEligible ? (
                              <span className="rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                Eligible
                              </span>
                            ) : (
                              <span
                                className="flex items-center gap-1 rounded bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-400"
                                title="Restricted system permission. Cannot be granted to custom roles to prevent privilege escalation."
                              >
                                <Lock className="h-2.5 w-2.5" />
                                Restricted
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
