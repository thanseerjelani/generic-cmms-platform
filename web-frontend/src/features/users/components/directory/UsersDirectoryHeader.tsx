export interface UsersDirectoryHeaderProps {
  total: number;
}

export function UsersDirectoryHeader({ total }: UsersDirectoryHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
      <div>
        <h1 className="font-display text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          Users Directory <span className="text-sm font-normal text-muted-foreground">({total})</span>
        </h1>
        <p className="text-xs text-muted-foreground">
          Manage authenticated employees, maintenance staff, and granted role authorities.
        </p>
      </div>
    </div>
  );
}

