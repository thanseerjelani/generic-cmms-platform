import React from 'react';
import { Activity, CheckCircle2, Cpu, ShieldCheck, Sparkles, Wrench } from 'lucide-react';

import { ThemeToggle } from '@/components/common/ThemeToggle';

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  return (
    <div className="relative min-h-screen w-full bg-background flex flex-col justify-between overflow-hidden">
      {/* ── Ambient Radial Glows (Reactbits / Modern Industrial aesthetic) ─────── */}
      <div className="pointer-events-none absolute top-[-15%] left-[-10%] h-[550px] w-[550px] rounded-full bg-primary/10 blur-[130px] dark:bg-primary/15" />
      <div className="pointer-events-none absolute bottom-[-15%] right-[-10%] h-[500px] w-[500px] rounded-full bg-accent/10 blur-[140px] dark:bg-accent/15" />

      {/* Technical dot-grid pattern overlay */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.035] dark:opacity-[0.06]"
        style={{
          backgroundImage: `radial-gradient(currentColor 1.2px, transparent 1.2px)`,
          backgroundSize: '24px 24px',
        }}
      />

      {/* ── Top Navigation Bar ────────────────────────────────────────────── */}
      <header className="relative z-10 flex h-16 w-full items-center justify-between px-6 sm:px-10 lg:px-14 border-b border-border/40 backdrop-blur-md bg-background/60">
        <div className="flex items-center gap-3">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-primary shadow-glow-sm text-primary-foreground font-bold">
            <Wrench className="h-4 w-4" />
            <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-accent border-2 border-background" />
          </div>
          <div>
            <div className="font-display text-sm font-extrabold tracking-tight text-foreground flex items-center gap-2">
              <span>GENERIC CMMS</span>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-primary/10 border border-primary/25 px-2 py-0.5 font-mono text-[9px] text-primary font-bold uppercase tracking-wider">
                <Sparkles className="h-2.5 w-2.5" /> Enterprise
              </span>
            </div>
            <div className="text-[10px] font-mono tracking-widest text-muted-foreground uppercase">
              Industrial Maintenance Platform
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/40 px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse" />
            Single-Tenant Instance
          </span>
          <ThemeToggle />
        </div>
      </header>

      {/* ── Main Workspace Area (Unified 2-Column Desktop Grid) ───────────── */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-10 sm:px-10 lg:px-14">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center">
          {/* Left Narrative & Engineering Overview (5 cols) */}
          <div className="hidden lg:flex lg:col-span-5 flex-col space-y-6 select-none animate-fade-in">
            <div className="space-y-3.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11px] font-semibold tracking-wider text-primary uppercase shadow-sm">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Industrial Precision · Core Systems</span>
              </div>
              <h1 className="font-display text-3xl xl:text-4xl font-extrabold tracking-tight text-foreground leading-tight">
                Maintenance work, <br />
                <span className="text-gradient-primary">engineered with control.</span>
              </h1>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Next-generation CMMS platform unifying industrial assets, preventive routines, shifts,
                and maintenance teams into a single high-performance cockpit.
              </p>
            </div>

            {/* Technical schematic telemetric status box */}
            <div className="rounded-xl border border-border/80 bg-card/60 backdrop-blur-md p-4 space-y-3 font-mono text-xs shadow-card">
              <div className="flex items-center justify-between text-muted-foreground pb-2.5 border-b border-border/50">
                <span className="flex items-center gap-2 text-foreground font-semibold tracking-wide">
                  <Activity className="h-3.5 w-3.5 text-primary" />
                  SYSTEM INVARIANTS
                </span>
                <span className="text-[10px] text-success flex items-center gap-1.5 font-bold tracking-wider uppercase">
                  <span className="h-2 w-2 rounded-full bg-success animate-ping" />
                  OPERATIONAL
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1 text-[11px]">
                <div className="space-y-0.5 rounded-lg bg-muted/30 p-2 border border-border/40">
                  <div className="text-muted-foreground text-[9px] uppercase tracking-wider flex items-center gap-1">
                    <Cpu className="h-2.5 w-2.5" /> DEPLOYMENT
                  </div>
                  <div className="text-foreground font-semibold font-mono">ON-PREM V1.3</div>
                </div>
                <div className="space-y-0.5 rounded-lg bg-muted/30 p-2 border border-border/40">
                  <div className="text-muted-foreground text-[9px] uppercase tracking-wider flex items-center gap-1">
                    <ShieldCheck className="h-2.5 w-2.5" /> SECURITY
                  </div>
                  <div className="text-foreground font-semibold font-mono">ARGON2ID / RBAC</div>
                </div>
              </div>
            </div>

            {/* Value Propositions */}
            <ul className="space-y-3 text-xs text-muted-foreground">
              <li className="flex items-start gap-2.5 group">
                <div className="flex h-5 w-5 rounded-full items-center justify-center bg-primary/10 border border-primary/20 text-primary shrink-0 mt-0.5 transition-transform group-hover:scale-110">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </div>
                <span className="leading-relaxed">Keep maintenance records, equipment, and assets strictly organized.</span>
              </li>
              <li className="flex items-start gap-2.5 group">
                <div className="flex h-5 w-5 rounded-full items-center justify-center bg-primary/10 border border-primary/20 text-primary shrink-0 mt-0.5 transition-transform group-hover:scale-110">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </div>
                <span className="leading-relaxed">Establish clear accountability across shifts, technicians, and managers.</span>
              </li>
              <li className="flex items-start gap-2.5 group">
                <div className="flex h-5 w-5 rounded-full items-center justify-center bg-primary/10 border border-primary/20 text-primary shrink-0 mt-0.5 transition-transform group-hover:scale-110">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </div>
                <span className="leading-relaxed">Reliable high-throughput foundation for continuous plant operations.</span>
              </li>
            </ul>
          </div>

          {/* Right Form Container (7 cols on desktop, centered) */}
          <div className="lg:col-span-7 flex justify-center lg:justify-end animate-fade-in">
            <div className="relative w-full max-w-lg">
              {/* Subtle card glow border background */}
              <div className="absolute -inset-0.5 rounded-2xl bg-gradient-to-r from-primary/30 via-accent/20 to-primary/30 opacity-70 blur-sm pointer-events-none" />
              
              <div className="relative w-full rounded-2xl border border-border/80 bg-card/95 backdrop-blur-xl p-6 sm:p-9 shadow-card-elevated">
                <div className="mb-6 space-y-1.5 text-left border-b border-border/60 pb-4">
                  <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                    {title}
                  </h2>
                  {subtitle && <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">{subtitle}</p>}
                </div>

                {children}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* ── Footer ───────────────────────────────────────────────────────── */}
      <footer className="relative z-10 flex flex-col sm:flex-row items-center justify-between px-6 sm:px-10 lg:px-14 py-4 text-[11px] text-muted-foreground border-t border-border/40 backdrop-blur-md bg-background/40 gap-2">
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          &copy; {new Date().getFullYear()} Generic Industrial Maintenance Platform
        </span>
        <span className="font-mono text-[10px]">Independent Enterprise Deployment · Strictly Confidential</span>
      </footer>
    </div>
  );
}
