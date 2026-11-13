import { Check } from 'lucide-react';

export interface SetupStepperStep {
  id: string;
  label: string;
}

interface SetupStepperProps {
  steps: SetupStepperStep[];
  /** 1-based current step index */
  currentStep: number;
  className?: string;
}

/**
 * Horizontal signup/setup stepper.
 * Completed = filled check, Active = elevated pill, Upcoming = muted.
 */
export function SetupStepper({ steps, currentStep, className = '' }: SetupStepperProps) {
  return (
    <nav
      aria-label="Setup progress"
      className={`flex w-full items-center gap-1 rounded-2xl bg-muted/70 p-1.5 ${className}`}
    >
      {steps.map((step, index) => {
        const stepNumber = index + 1;
        const isCompleted = stepNumber < currentStep;
        const isActive = stepNumber === currentStep;
        const isUpcoming = stepNumber > currentStep;

        return (
          <div
            key={step.id}
            aria-current={isActive ? 'step' : undefined}
            className={`flex min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 transition-all ${
              isActive
                ? 'bg-card text-foreground shadow-sm ring-1 ring-border/60'
                : 'bg-transparent'
            }`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                isCompleted
                  ? 'bg-foreground text-background'
                  : isActive
                    ? 'border border-foreground bg-card text-foreground'
                    : 'border border-muted-foreground/30 text-muted-foreground/50'
              }`}
            >
              {isCompleted ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : stepNumber}
            </span>
            <span
              className={`truncate text-sm font-medium ${
                isUpcoming ? 'text-muted-foreground/50' : 'text-foreground'
              }`}
            >
              {step.label}
            </span>
          </div>
        );
      })}
    </nav>
  );
}

export const SETUP_FLOW_STEPS: SetupStepperStep[] = [
  { id: 'admin', label: 'Admin' },
  { id: 'organization', label: 'Organization' },
];
