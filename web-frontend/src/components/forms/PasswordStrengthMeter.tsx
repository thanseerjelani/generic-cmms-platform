import { Check } from 'lucide-react';

export interface PasswordStrengthCheck {
  id: string;
  label: string;
  passed: boolean;
}

export interface PasswordStrengthResult {
  score: number;
  label: 'Too weak' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  checks: PasswordStrengthCheck[];
}

/**
 * Evaluates password strength against MaintOps policy:
 * 8–128 chars, no whitespace. Longer passphrases score higher.
 */
export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const lengthOk = password.length >= 8;
  const maxOk = password.length <= 128;
  const noWhitespace = password.length > 0 && !/\s/.test(password);
  const longerPassphrase = password.length >= 12;

  const checks: PasswordStrengthCheck[] = [
    { id: 'min', label: 'At least 8 characters', passed: lengthOk },
    { id: 'whitespace', label: 'No whitespace characters', passed: noWhitespace },
    { id: 'max', label: 'At most 128 characters', passed: password.length === 0 ? false : maxOk },
    { id: 'length12', label: '12+ characters recommended', passed: longerPassphrase },
  ];

  let score = 0;
  if (lengthOk) score += 1;
  if (noWhitespace) score += 1;
  if (maxOk && password.length > 0) score += 1;
  if (longerPassphrase) score += 1;
  if (password.length >= 16 && noWhitespace) score = Math.min(4, score + 0); // already capped

  // Empty password shows zero bars
  if (!password) {
    score = 0;
  }

  const label: PasswordStrengthResult['label'] =
    score <= 0 ? 'Too weak' : score === 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : 'Strong';

  return { score, label, checks };
}

const BAR_COLORS: Record<PasswordStrengthResult['label'], string> = {
  'Too weak': 'bg-muted',
  Weak: 'bg-destructive',
  Fair: 'bg-amber-500',
  Good: 'bg-orange-500',
  Strong: 'bg-emerald-500',
};

const LABEL_COLORS: Record<PasswordStrengthResult['label'], string> = {
  'Too weak': 'text-muted-foreground',
  Weak: 'text-destructive',
  Fair: 'text-amber-600 dark:text-amber-400',
  Good: 'text-orange-600 dark:text-orange-400',
  Strong: 'text-emerald-600 dark:text-emerald-400',
};

interface PasswordStrengthMeterProps {
  password: string;
  className?: string;
}

export function PasswordStrengthMeter({ password, className = '' }: PasswordStrengthMeterProps) {
  const result = evaluatePasswordStrength(password);
  const filled = password ? result.score : 0;
  const barColor = password ? BAR_COLORS[result.label] : 'bg-muted';

  return (
    <div className={`space-y-3 ${className}`.trim()}>
      <div className="flex items-center gap-3">
        <div className="grid flex-1 grid-cols-4 gap-1.5">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className={`h-1.5 rounded-full transition-colors ${
                index < filled ? barColor : 'bg-muted'
              }`}
            />
          ))}
        </div>
        <span className={`text-xs font-semibold ${password ? LABEL_COLORS[result.label] : 'text-muted-foreground'}`}>
          {password ? result.label : '—'}
        </span>
      </div>

      <ul className="space-y-1.5">
        {result.checks.map((check) => (
          <li key={check.id} className="flex items-center gap-2 text-xs">
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                check.passed
                  ? 'bg-emerald-500 text-white'
                  : 'border border-muted-foreground/35 text-transparent'
              }`}
            >
              <Check className="h-2.5 w-2.5" strokeWidth={3} />
            </span>
            <span className={check.passed ? 'text-foreground' : 'text-muted-foreground'}>
              {check.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
