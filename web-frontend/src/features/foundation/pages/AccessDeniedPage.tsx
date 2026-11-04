import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/Button';

export function AccessDeniedPage() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center p-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-4">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
        Access Restricted
      </h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        Your current role assignment does not possess the granular permissions required to view or
        manage this resource.
      </p>
      <div className="mt-6 flex gap-3">
        <Button variant="primary" size="md" asChild>
          <Link to="/">Return to Dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
