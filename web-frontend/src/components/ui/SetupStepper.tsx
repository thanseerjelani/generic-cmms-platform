import { Check } from 'lucide-react';

export interface SetupStepperStep {
  id: string;
  label: string;
  description?: string;
}

interface SetupStepperProps {
  steps: SetupStepperStep[];
  /** 1-based current step index */
  currentStep: number;
  className?: string;
}

/**
 * Horizontal setup stepper (check / number + connector line).
 */
export function SetupStepper({ steps, currentStep, className = '' }: SetupStepperProps) {
  return (
    <nav aria-label="Setup progress" className={`w-full ${className}`}>
      <ol className="flex items-start gap-0">
        {steps.map((step, index) => {
          const stepNumber = index + 1;
          const isCompleted = stepNumber < currentStep;
          const isActive = stepNumber === currentStep;
          const isUpcoming = stepNumber > currentStep;
          const isLast = index === steps.length - 1;

          return (
            <li
              key={step.id}
              aria-current={isActive ? 'step' : undefined}
              className={`flex min-w-0 items-start ${isLast ? 'flex-none' : 'flex-1'}`}
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                    isCompleted
                      ? 'bg-primary/15 text-primary'
                      : isActive
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {isCompleted ? <Check className="h-4 w-4" strokeWidth={2.5} /> : stepNumber}
                </span>
                <div className="min-w-0 pt-0.5">
                  <div
                    className={`truncate text-sm font-semibold ${
                      isUpcoming ? 'text-muted-foreground' : 'text-foreground'
                    }`}
                  >
                    {step.label}
                  </div>
                  {step.description && (
                    <div
                      className={`mt-0.5 truncate text-xs ${
                        isUpcoming ? 'text-muted-foreground/60' : 'text-muted-foreground'
                      }`}
                    >
                      {step.description}
                    </div>
                  )}
                </div>
              </div>

              {!isLast && (
                <div
                  aria-hidden="true"
                  className={`mx-4 mt-4 h-px min-w-[2.5rem] flex-1 ${
                    isCompleted ? 'bg-primary' : 'bg-border'
                  }`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export const SETUP_FLOW_STEPS: SetupStepperStep[] = [
  {
    id: 'admin',
    label: 'Admin Account',
    description: 'Create administrator credentials',
  },
  {
    id: 'organization',
    label: 'Organization',
    description: 'Configure plant identity',
  },
];
