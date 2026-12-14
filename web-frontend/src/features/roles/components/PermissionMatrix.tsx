import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  Boxes,
  Check,
  ChevronDown,
  ClipboardCheck,
  FileText,
  Info,
  Lock,
  MapPin,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  Star,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { Eye } from 'lucide-react';

import type { Permission } from '@/types/api';

export interface PermissionMatrixProps {
  permissions: Permission[];
  selectedCodes: string[];
  onChange?: (selectedCodes: string[]) => void;
  readOnly?: boolean;
  disabled?: boolean;
  allowRestricted?: boolean;
  className?: string;
}

type CrudActionKey = 'read' | 'create' | 'update' | 'delete';

interface ModuleBuckets {
  moduleCode: string;
  label: string;
  subtitle: string;
  read: Permission[];
  create: Permission[];
  update: Permission[];
  delete: Permission[];
  advanced: Permission[];
  all: Permission[];
}

function formatModuleName(code: string): string {
  const overrides: Record<string, string> = {
    RBAC: 'Roles & Access Control',
    PM: 'Preventive Maintenance',
    ORGANIZATION: 'Organization Governance',
    WORK_ORDERS: 'Work Orders',
    LOCATIONS: 'Locations',
    LOCATION_TYPES: 'Location Types',
    INVENTORY: 'Inventory',
    ASSETS: 'Assets',
    USERS: 'Users',
    TEAMS: 'Teams',
    DOCUMENTS: 'Documents',
    CHECKLISTS: 'Checklists',
    REPORTS: 'Reports',
    SETTINGS: 'Settings',
  };
  if (overrides[code.toUpperCase()]) {
    return overrides[code.toUpperCase()];
  }
  return code
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function getModuleSubtitle(code: string): string {
  const key = code.toUpperCase();
  const map: Record<string, string> = {
    ASSETS: 'Manage assets and equipment',
    USERS: 'Manage system users',
    TEAMS: 'Manage maintenance teams',
    INVENTORY: 'Manage inventory items and stock',
    CHECKLISTS: 'Manage checklists and responses',
    DOCUMENTS: 'Manage documents and files',
    WORK_ORDERS: 'Manage work orders and approvals',
    PM: 'Manage PM schedules and logs',
    LOCATIONS: 'Manage plant and site locations',
    LOCATION_TYPES: 'Manage location type hierarchy',
    RBAC: 'Manage roles and permissions',
    ORGANIZATION: 'Manage organization settings',
    REPORTS: 'View and generate reports',
  };
  return map[key] ?? `Manage ${formatModuleName(code).toLowerCase()} permissions`;
}

function getModuleIcon(code: string): {
  Icon: React.ComponentType<{ className?: string }>;
  boxClass: string;
} {
  const key = code.toUpperCase();
  if (key.includes('ASSET')) {
    return { Icon: Boxes, boxClass: 'bg-primary/10 text-primary' };
  }
  if (key.includes('USER') || key.includes('TEAM')) {
    return { Icon: Users, boxClass: 'bg-success/10 text-success' };
  }
  if (key.includes('INVENTORY')) {
    return { Icon: Package, boxClass: 'bg-warning/10 text-warning' };
  }
  if (key.includes('DOC')) {
    return { Icon: FileText, boxClass: 'bg-info/10 text-info' };
  }
  if (key.includes('CHECKLIST')) {
    return { Icon: ClipboardCheck, boxClass: 'bg-primary/10 text-primary' };
  }
  if (key.includes('WORK') || key.includes('PM')) {
    return { Icon: Wrench, boxClass: 'bg-success/10 text-success' };
  }
  if (key.includes('LOCATION')) {
    return { Icon: MapPin, boxClass: 'bg-info/10 text-info' };
  }
  return { Icon: Shield, boxClass: 'bg-primary/10 text-primary' };
}

function classifyAction(perm: Permission): CrudActionKey | 'advanced' {
  const action = (perm.action_code || perm.code.split('.').pop() || '').toLowerCase();
  if (action === 'read' || action === 'view' || action === 'list') return 'read';
  if (action === 'create' || action === 'add') return 'create';
  if (action === 'update' || action === 'edit') return 'update';
  if (action === 'delete' || action === 'remove') return 'delete';
  return 'advanced';
}

export function PermissionMatrix({
  permissions,
  selectedCodes,
  onChange,
  readOnly = false,
  disabled = false,
  allowRestricted = false,
  className = '',
}: PermissionMatrixProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [advancedMenu, setAdvancedMenu] = useState<{
    moduleCode: string;
    label: string;
    perms: Permission[];
    top: number;
    left: number;
    openUpward: boolean;
  } | null>(null);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);

  const selectedSet = useMemo(() => new Set(selectedCodes), [selectedCodes]);

  const moduleBuckets = useMemo<ModuleBuckets[]>(() => {
    // Normalize casing so seed typos like LOCATIONS vs locations collapse to one row.
    const map = new Map<string, Permission[]>();
    for (const perm of permissions) {
      const moduleKey = (perm.module_code || 'GENERAL').toLowerCase();
      const existing = map.get(moduleKey);
      if (existing) {
        existing.push(perm);
      } else {
        map.set(moduleKey, [perm]);
      }
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => formatModuleName(a).localeCompare(formatModuleName(b)))
      .map(([moduleCode, perms]) => {
        const read: Permission[] = [];
        const create: Permission[] = [];
        const update: Permission[] = [];
        const del: Permission[] = [];
        const advanced: Permission[] = [];

        for (const p of perms) {
          const kind = classifyAction(p);
          if (kind === 'read') read.push(p);
          else if (kind === 'create') create.push(p);
          else if (kind === 'update') update.push(p);
          else if (kind === 'delete') del.push(p);
          else advanced.push(p);
        }

        return {
          moduleCode,
          label: formatModuleName(moduleCode),
          subtitle: getModuleSubtitle(moduleCode),
          read,
          create,
          update,
          delete: del,
          advanced,
          all: perms,
        };
      });
  }, [permissions]);

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return moduleBuckets;
    return moduleBuckets.filter(
      (mod) =>
        mod.label.toLowerCase().includes(q) ||
        mod.moduleCode.toLowerCase().includes(q) ||
        mod.subtitle.toLowerCase().includes(q) ||
        mod.all.some(
          (p) =>
            p.code.toLowerCase().includes(q) ||
            (p.description ?? '').toLowerCase().includes(q),
        ),
    );
  }, [moduleBuckets, searchQuery]);

  useEffect(() => {
    if (!advancedMenu) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAdvancedMenu(null);
    };
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        (!triggerBtnRef.current || !triggerBtnRef.current.contains(target))
      ) {
        setAdvancedMenu(null);
      }
    };
    const handleScroll = (e: Event) => {
      if (
        popoverRef.current &&
        e.target instanceof Node &&
        popoverRef.current.contains(e.target)
      ) {
        return;
      }
      setAdvancedMenu(null);
    };
    const handleResize = () => setAdvancedMenu(null);

    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [advancedMenu]);

  const isEligible = (p: Permission) => allowRestricted || p.assignable_to_custom_roles;

  const togglePermissions = (targetPerms: Permission[]) => {
    if (readOnly || disabled || !onChange) return;
    const eligible = targetPerms.filter(isEligible);
    if (eligible.length === 0) return;

    const allChecked = eligible.every((p) => selectedSet.has(p.code));
    const next = new Set(selectedCodes);
    if (allChecked) {
      for (const p of eligible) next.delete(p.code);
    } else {
      for (const p of eligible) next.add(p.code);
    }
    onChange(Array.from(next));
  };

  const handleSelectAll = () => {
    if (readOnly || disabled || !onChange) return;
    const next = new Set(selectedCodes);
    for (const mod of filteredModules) {
      for (const p of mod.all) {
        if (isEligible(p)) next.add(p.code);
      }
    }
    onChange(Array.from(next));
  };

  const handleClearAll = () => {
    if (readOnly || disabled || !onChange) return;
    const visibleCodes = new Set(filteredModules.flatMap((m) => m.all.map((p) => p.code)));
    onChange(selectedCodes.filter((code) => !visibleCodes.has(code)));
  };

  const handleToggleColumn = (action: CrudActionKey) => {
    const columnPerms = filteredModules.flatMap((m) => m[action]);
    togglePermissions(columnPerms);
  };

  const getColumnCheckedState = (action: CrudActionKey) => {
    const eligible = filteredModules.flatMap((m) => m[action]).filter(isEligible);
    if (eligible.length === 0) return { all: false, some: false };
    const selectedCount = eligible.filter((p) => selectedSet.has(p.code)).length;
    return {
      all: selectedCount === eligible.length,
      some: selectedCount > 0 && selectedCount < eligible.length,
    };
  };

  const renderCheckboxCell = (perms: Permission[], label: string) => {
    if (perms.length === 0) {
      return <span className="text-muted-foreground/40">—</span>;
    }

    const eligible = perms.filter(isEligible);
    const selectedCount = perms.filter((p) => selectedSet.has(p.code)).length;
    const allSelected = selectedCount === perms.length;
    const someSelected = selectedCount > 0 && selectedCount < perms.length;
    const canInteract = !readOnly && !disabled && eligible.length > 0;

    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={allSelected ? true : someSelected ? 'mixed' : false}
        aria-label={label}
        disabled={!canInteract}
        onClick={() => togglePermissions(perms)}
        className={`inline-flex h-4 w-4 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          allSelected || someSelected
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-input bg-background'
        } ${!canInteract ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-primary'}`}
      >
        {allSelected ? (
          <Check className="h-3 w-3 stroke-[3]" />
        ) : someSelected ? (
          <Minus className="h-3 w-3 stroke-[3]" />
        ) : null}
      </button>
    );
  };

  const readCol = getColumnCheckedState('read');
  const createCol = getColumnCheckedState('create');
  const updateCol = getColumnCheckedState('update');
  const deleteCol = getColumnCheckedState('delete');

  return (
    <div
      className={`rounded-xl border border-border bg-card shadow-card overflow-hidden ${className}`}
      data-testid="permission-matrix"
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/20 px-4 py-3">
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search modules..."
            aria-label="Search modules"
            data-testid="permission-search-input"
            className="h-9 w-full rounded-lg border border-input bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={handleSelectAll}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5 text-primary" />
              Select All
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleClearAll}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5 text-muted-foreground" />
              Clear All
            </button>

            <span className="hidden h-5 w-px bg-border sm:inline-block" />

            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-background p-1">
              {(
                [
                  { key: 'read', label: 'Grant Read', Icon: Eye, state: readCol },
                  { key: 'create', label: 'Grant Create', Icon: Plus, state: createCol },
                  { key: 'update', label: 'Grant Update', Icon: Pencil, state: updateCol },
                  { key: 'delete', label: 'Grant Delete', Icon: Trash2, state: deleteCol },
                ] as const
              ).map(({ key, label, Icon, state }) => (
                <button
                  key={key}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleToggleColumn(key)}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                    state.all
                      ? 'bg-primary/10 text-primary'
                      : state.some
                        ? 'bg-primary/5 text-primary'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Module x CRUD + Advanced Table */}
      <div className="overflow-x-auto">
        {filteredModules.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <ShieldAlert className="h-8 w-8 text-muted-foreground mx-auto stroke-1" />
            <p className="text-xs font-medium text-foreground">No modules match your search</p>
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/30 text-[11px] font-semibold text-muted-foreground">
              <tr>
                <th className="px-4 py-3">
                  <span className="inline-flex items-center gap-1.5">
                    <Boxes className="h-3.5 w-3.5 text-primary" />
                    Module
                  </span>
                </th>
                <th className="px-4 py-3 text-center">
                  <span className="inline-flex items-center justify-center gap-1">
                    <Eye className="h-3.5 w-3.5" />
                    Read
                  </span>
                </th>
                <th className="px-4 py-3 text-center">
                  <span className="inline-flex items-center justify-center gap-1">
                    <Plus className="h-3.5 w-3.5" />
                    Create
                  </span>
                </th>
                <th className="px-4 py-3 text-center">
                  <span className="inline-flex items-center justify-center gap-1">
                    <Pencil className="h-3.5 w-3.5" />
                    Update
                  </span>
                </th>
                <th className="px-4 py-3 text-center">
                  <span className="inline-flex items-center justify-center gap-1">
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </span>
                </th>
                <th className="px-4 py-3 text-center">
                  <span className="inline-flex items-center justify-center gap-1">
                    <Star className="h-3.5 w-3.5" />
                    Advanced
                  </span>
                </th>
                <th className="w-10 px-3 py-3 text-center">
                  <span className="sr-only">Info</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredModules.map((mod) => {
                const { Icon, boxClass } = getModuleIcon(mod.moduleCode);
                const advSelectedCount = mod.advanced.filter((p) =>
                  selectedSet.has(p.code),
                ).length;
                const modSelectedCount = mod.all.filter((p) => selectedSet.has(p.code)).length;
                const isAdvOpen = advancedMenu?.moduleCode === mod.moduleCode;

                return (
                  <tr
                    key={mod.moduleCode}
                    data-testid={`module-${mod.moduleCode}`}
                    className="hover:bg-muted/20 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${boxClass}`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-foreground">{mod.label}</div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {mod.subtitle}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3 text-center">
                      {renderCheckboxCell(mod.read, `${mod.label} Read`)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {renderCheckboxCell(mod.create, `${mod.label} Create`)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {renderCheckboxCell(mod.update, `${mod.label} Update`)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {renderCheckboxCell(mod.delete, `${mod.label} Delete`)}
                    </td>

                    <td className="px-4 py-3 text-center">
                      {mod.advanced.length === 0 ? (
                        <span className="inline-flex h-7 min-w-[76px] items-center justify-center rounded-md border border-border/60 bg-muted/40 px-2.5 text-[11px] text-muted-foreground">
                          —
                        </span>
                      ) : (
                        <button
                          ref={isAdvOpen ? triggerBtnRef : undefined}
                          type="button"
                          onClick={(e) => {
                            if (isAdvOpen) {
                              setAdvancedMenu(null);
                              return;
                            }
                            const rect = e.currentTarget.getBoundingClientRect();
                            const openUpward = rect.bottom + 240 > window.innerHeight;
                            setAdvancedMenu({
                              moduleCode: mod.moduleCode,
                              label: mod.label,
                              perms: mod.advanced,
                              top: openUpward ? rect.top - 6 : rect.bottom + 6,
                              left: Math.min(rect.left - 80, window.innerWidth - 310),
                              openUpward,
                            });
                          }}
                          data-testid={`advanced-perms-btn-${mod.moduleCode}`}
                          className={`inline-flex h-7 min-w-[84px] items-center justify-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors ${
                            advSelectedCount > 0
                              ? 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15'
                              : 'border-border bg-background text-foreground hover:bg-muted'
                          }`}
                        >
                          <span>
                            View ({advSelectedCount > 0 ? `${advSelectedCount}/` : ''}
                            {mod.advanced.length})
                          </span>
                          <ChevronDown className="h-3 w-3" />
                        </button>
                      )}
                    </td>

                    <td className="px-3 py-3 text-center">
                      <Tooltip
                        title={`${modSelectedCount} of ${mod.all.length} permissions granted in ${mod.label}`}
                      >
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
                          <Info className="h-3.5 w-3.5" />
                        </span>
                      </Tooltip>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Advanced Permissions Portal Popover */}
      {advancedMenu &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={`Advanced Permissions (${advancedMenu.label})`}
            style={{
              position: 'fixed',
              top: advancedMenu.top,
              left: Math.max(12, advancedMenu.left),
              transform: advancedMenu.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className="z-50 w-72 origin-top animate-dropdown-in rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-card-elevated"
          >
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-border pb-2">
              <div className="text-xs font-semibold text-foreground">
                Advanced Permissions ({advancedMenu.label})
              </div>
              <button
                type="button"
                onClick={() => setAdvancedMenu(null)}
                aria-label="Close advanced permissions"
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {advancedMenu.perms.map((perm) => {
                const checked = selectedSet.has(perm.code);
                const eligible = isEligible(perm);
                const interactive = !readOnly && !disabled && eligible;

                return (
                  <label
                    key={perm.code}
                    className={`flex items-start gap-2 rounded-md px-2 py-1.5 text-xs ${
                      interactive ? 'cursor-pointer hover:bg-muted/50' : 'opacity-65'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!interactive}
                      onChange={() => {
                        if (!interactive || !onChange) return;
                        const next = new Set(selectedCodes);
                        if (next.has(perm.code)) next.delete(perm.code);
                        else next.add(perm.code);
                        onChange(Array.from(next));
                      }}
                      className="mt-0.5 h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-mono text-[11px] font-medium text-foreground">
                        {perm.code}
                        {!eligible && <Lock className="h-3 w-3 text-warning" />}
                      </span>
                      {perm.description && (
                        <span className="block text-[10px] text-muted-foreground">
                          {perm.description}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="mt-2 flex items-center gap-1.5 border-t border-border pt-2 text-[10px] text-muted-foreground">
              <Info className="h-3 w-3 shrink-0" />
              <span>These are special permissions for this module.</span>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
