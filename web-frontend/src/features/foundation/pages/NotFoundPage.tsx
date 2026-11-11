import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/Button';

export function NotFoundPage() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center p-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground mb-4">
        <Compass className="h-6 w-6" />
      </div>
      <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
        Page Not Found
      </h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        The requested URL was not found in the MaintOps platform.
      </p>
      <div className="mt-6">
        <Button variant="primary" size="md" asChild>
          <Link to="/">Back to Overview</Link>
        </Button>
      </div>
    </div>
  );
}
