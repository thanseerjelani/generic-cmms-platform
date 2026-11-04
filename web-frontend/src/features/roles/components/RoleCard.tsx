import { Check, Edit2, ExternalLink, PowerOff, ShieldCheck, Sparkles } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import type { Role } from '@/types/api';

export interface RoleCardProps {
  role: Role;
  onInspect: (role: Role) => void;
  onEdit?: (role: Role) => void;
  onDeactivate?: (role: Role) => void;
  className?: string;
}

/**
 * Reusable RoleCard component for Role Directory views.
 * Clearly differentiates built-in system roles and organization custom roles,
 * displaying status badges, descriptions, and contextual action buttons.
 */
export function RoleCard({
  role,
  onInspect,
  onEdit,
  onDeactivate,
  className = '',
}: RoleCardProps) {
  const isSystem = role.is_system;
  const isActive = role.is_active !== false;

  return (
    <div
      data-testid={`role-card-${role.code}`}
      className={`rounded-xl border bg-card p-5 shadow-xs flex flex-col justify-between transition-all hover:border-primary/40 ${
        !isActive ? 'opacity-70 bg-muted/20' : ''
      } ${isSystem ? 'border-border/80' : 'border-indigo-500/20'} ${className}`}
    >
      <div className="space-y-3">
        {/* Top Badges */}
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
              isSystem
                ? 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20'
                : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20'
            }`}
          >
            {isSystem ? (
              <>
                <ShieldCheck className="h-3 w-3" />
                System Role
              </>
            ) : (
              <>
                <Sparkles className="h-3 w-3" />
                Custom Role
              </>
            )}
          </span>

          <div className="flex items-center gap-1.5">
            {isActive ? (
              <span className="flex items-center gap-1 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-bold">
                <Check className="h-2.5 w-2.5" />
                Active
              </span>
            ) : (
              <span className="flex items-center gap-1 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-2 py-0.5 text-[10px] font-bold">
                <PowerOff className="h-2.5 w-2.5" />
                Inactive
              </span>
            )}
          </div>
        </div>

        {/* Title & Code */}
        <div>
          <h3 className="font-display text-base font-bold text-foreground tracking-tight">
            {role.name}
          </h3>
          <div className="font-mono text-xs text-primary font-semibold mt-0.5">
            {role.code}
          </div>
        </div>

        {/* Description */}
        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
          {role.description || (isSystem ? 'Built-in system role' : 'Organization custom role')}
        </p>
      </div>

      {/* Bottom Actions */}
      <div className="pt-4 mt-4 border-t border-border flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onInspect(role)}
          rightIcon={<ExternalLink className="h-3.5 w-3.5" />}
          data-testid={`inspect-role-${role.code}`}
        >
          View Permissions
        </Button>

        {/* Built-in roles must NEVER expose Edit or Deactivate */}
        {!isSystem && (
          <div className="flex items-center gap-1">
            {onEdit && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onEdit(role)}
                leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                data-testid={`edit-role-${role.code}`}
                title="Edit role details and permissions"
              >
                Edit
              </Button>
            )}

            {onDeactivate && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onDeactivate(role)}
                leftIcon={<PowerOff className="h-3.5 w-3.5" />}
                className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                data-testid={`deactivate-role-${role.code}`}
                title="Deactivate this custom role"
              >
                Deactivate
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
