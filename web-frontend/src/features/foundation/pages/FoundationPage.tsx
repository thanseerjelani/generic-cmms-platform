/**
 * Foundation placeholder page — Milestone 0 only.
 *
 * Confirms that the Vite + React + Tailwind + React Router stack is wired
 * correctly. This page is replaced in Milestone 2 (auth UI) with a real
 * login/dashboard flow.
 */
export function FoundationPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background p-8 text-center">
      {/* Status badge */}
      <span className="animate-fade-in rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-primary">
        Milestone 0 — Foundation
      </span>

      {/* Heading */}
      <h1 className="animate-fade-in font-display text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
        CMMS Platform
      </h1>
      <p className="animate-fade-in max-w-md text-base text-muted-foreground">
        The React + Vite + Tailwind CSS v3 + TanStack Query foundation is operational. Identity
        &amp; Access will be implemented in Milestone 1.
      </p>

      {/* Stack confirmation pills */}
      <div className="animate-fade-in mt-2 flex flex-wrap justify-center gap-2">
        {[
          'React 18',
          'TypeScript',
          'Vite',
          'Tailwind CSS v3',
          'React Router v6',
          'TanStack Query v5',
          'Zustand',
          'Axios',
          'Zod',
        ].map((label) => (
          <span
            key={label}
            className="rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-card-foreground"
          >
            {label}
          </span>
        ))}
      </div>
    </main>
  );
}
