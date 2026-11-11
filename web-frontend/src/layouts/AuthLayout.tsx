import React, { useEffect, useRef } from 'react';
import { Activity, CalendarCheck, Wrench } from 'lucide-react';

import { CmtiLogo, MaintOpsLogo } from '@/components/branding';
import { ThemeToggle } from '@/components/common/ThemeToggle';

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

const CAPABILITIES = [
  { icon: Wrench, label: ['Work Orders &', 'Execution'] },
  { icon: CalendarCheck, label: ['Preventive', 'Maintenance'] },
  { icon: Activity, label: ['Condition &', 'Monitoring'] },
];

/**
 * Decorative, cursor-reactive backdrop.
 *
 * - Light theme: soft filled waves in the bottom-left corner.
 * - Dark theme: glowing wave lines and a sweeping arc.
 *
 * The wave layer drifts gently toward the pointer and a soft spotlight
 * follows it. Updates run through requestAnimationFrame and write straight to the DOM,
 * so React does not re-render on pointer movement and foreground text never moves.
 * Respects `prefers-reduced-motion`.
 */
function AuthBackdrop() {
  const rootRef = useRef<HTMLDivElement>(null);
  const wavesRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const page = root?.parentElement;
    if (!root || !page) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const MAX_SHIFT = 24;
    const EASE = 0.08;
    const target = { x: 0.5, y: 0.5, o: 0 };
    const current = { x: 0.5, y: 0.5, o: 0 };
    let frame = 0;

    const tick = () => {
      current.x += (target.x - current.x) * EASE;
      current.y += (target.y - current.y) * EASE;
      current.o += (target.o - current.o) * EASE;

      const { width, height } = page.getBoundingClientRect();
      const dx = (current.x - 0.5) * MAX_SHIFT;
      const dy = (current.y - 0.5) * MAX_SHIFT;

      if (wavesRef.current) {
        wavesRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      }
      if (spotRef.current) {
        spotRef.current.style.transform = `translate3d(${current.x * width - 300}px, ${
          current.y * height - 300
        }px, 0)`;
        spotRef.current.style.opacity = String(current.o);
      }

      const settled =
        Math.abs(target.x - current.x) < 0.0005 &&
        Math.abs(target.y - current.y) < 0.0005 &&
        Math.abs(target.o - current.o) < 0.005;
      frame = settled ? 0 : requestAnimationFrame(tick);
    };

    const start = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const onMove = (e: MouseEvent) => {
      const rect = page.getBoundingClientRect();
      target.x = (e.clientX - rect.left) / rect.width;
      target.y = (e.clientY - rect.top) / rect.height;
      target.o = 1;
      start();
    };

    const onLeave = () => {
      target.x = 0.5;
      target.y = 0.5;
      target.o = 0;
      start();
    };

    page.addEventListener('mousemove', onMove);
    page.addEventListener('mouseleave', onLeave);
    return () => {
      page.removeEventListener('mousemove', onMove);
      page.removeEventListener('mouseleave', onLeave);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={rootRef} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Base tint — airy blue-white (light) / deep navy (dark) */}
      <div className="absolute inset-0 bg-gradient-to-br from-card via-background to-primary/[0.06] dark:from-primary/[0.14] dark:via-background dark:to-primary/[0.10]" />
      <div className="absolute -top-40 left-1/3 h-[520px] w-[720px] rounded-full bg-primary/[0.05] blur-3xl dark:bg-primary/[0.12]" />

      {/* Cursor spotlight */}
      <div
        ref={spotRef}
        className="absolute left-0 top-0 h-[600px] w-[600px] rounded-full opacity-0 will-change-transform"
        style={{
          background:
            'radial-gradient(circle, hsl(var(--primary) / 0.10) 0%, hsl(var(--primary) / 0.04) 35%, transparent 65%)',
        }}
      />

      {/* Wave layer — oversized so edges never show while drifting */}
      <div ref={wavesRef} className="absolute -inset-8 text-primary will-change-transform">
        <svg
          className="h-full w-full"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
        >
          <defs>
            <filter id="auth-wave-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="7" />
            </filter>
          </defs>

          {/* Filled waves (both themes) */}
          <path
            d="M0 600 C 220 540, 430 590, 620 690 S 960 880, 1120 900 L0 900 Z"
            fill="currentColor"
            className="opacity-[0.07] dark:opacity-[0.10]"
          />
          <path
            d="M0 700 C 200 640, 400 680, 560 760 S 820 900, 920 900 L0 900 Z"
            fill="currentColor"
            className="opacity-[0.06] dark:opacity-[0.12]"
          />

          {/* Light: soft upper sweep near the top-left */}
          <path
            d="M0 140 C 260 60, 520 40, 820 0 L0 0 Z"
            fill="currentColor"
            className="opacity-[0.035] dark:opacity-0"
          />

          {/* Dark: glowing wave lines */}
          <g className="opacity-0 dark:opacity-100">
            <path
              d="M0 660 C 240 580, 460 630, 640 730 S 960 890, 1100 900"
              stroke="currentColor"
              strokeWidth="10"
              filter="url(#auth-wave-glow)"
              className="opacity-50"
            />
            <path
              d="M0 660 C 240 580, 460 630, 640 730 S 960 890, 1100 900"
              stroke="currentColor"
              strokeWidth="2.5"
            />
            <path
              d="M0 740 C 220 680, 420 720, 580 800 S 840 900, 940 900"
              stroke="hsl(var(--accent))"
              strokeWidth="1.5"
              className="opacity-60"
            />
            {/* Sweeping arc behind the card */}
            <path
              d="M760 0 C 940 140, 1060 330, 1110 560"
              stroke="currentColor"
              strokeWidth="8"
              filter="url(#auth-wave-glow)"
              className="opacity-40"
            />
            <path
              d="M760 0 C 940 140, 1060 330, 1110 560"
              stroke="currentColor"
              strokeWidth="1.5"
              className="opacity-80"
            />
          </g>
        </svg>
      </div>
    </div>
  );
}

/**
 * Authentication & onboarding shell (Login, Register, Org Setup, Resume,
 * Accept Invitation, Verify Email).
 *
 * Single full-bleed canvas: brand narrative on the left, form card on the
 * right, utility row top-right and a three-part institutional footer.
 */
export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  const year = new Date().getFullYear();

  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-hidden bg-background">
      <AuthBackdrop />

      {/* ── Top utility row ───────────────────────────────────────────────── */}
      <header className="relative z-10 flex items-center justify-between px-6 sm:px-10 xl:px-12 2xl:px-16 pt-5">
        <div className="lg:hidden">
          <MaintOpsLogo variant="compact" size="sm" onDark={false} />
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden sm:inline-flex h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground shadow-card">
            <span className="h-2 w-2 rounded-full bg-success" />
            On-Premises Deployment
          </span>
          <ThemeToggle />
        </div>
      </header>

      {/* ── Main canvas ───────────────────────────────────────────────────── */}
      <main className="relative z-10 flex flex-1 items-center px-6 sm:px-10 xl:px-12 2xl:px-16 py-6">
        <div className="mx-auto grid w-full max-w-[1520px] grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)] xl:gap-24">
          {/* Brand narrative (desktop) */}
          <section className="hidden lg:block animate-fade-in">
            <MaintOpsLogo variant="hero" />

            <div aria-hidden="true" className="mt-8 h-1 w-14 rounded-full bg-primary dark:bg-accent" />

            <h1 className="mt-7 font-display text-[3rem] xl:text-[3.4rem] 2xl:text-[3.6rem] font-extrabold tracking-tight leading-[1.08] text-foreground">
              Maintenance, Managed.
              <br />
              <span className="text-primary dark:text-accent">Operations, Optimised.</span>
            </h1>

            <p className="mt-5 max-w-xl text-lg xl:text-[19px] leading-relaxed text-muted-foreground">
              Unify industrial assets, maintenance routines, shifts and teams into a single,
              high-performance operations platform.
            </p>

            <ul className="mt-10 grid max-w-xl grid-cols-3 divide-x divide-border">
              {CAPABILITIES.map(({ icon: Icon, label }) => (
                <li key={label.join(' ')} className="flex flex-col items-center gap-3 px-5 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary dark:border-primary/40 dark:bg-primary/15 dark:shadow-glow-sm">
                    <Icon className="h-6 w-6" />
                  </span>
                  <span className="text-[15px] font-semibold leading-snug text-foreground">
                    {label[0]}
                    <br />
                    {label[1]}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* Form card */}
          <section className="mx-auto w-full max-w-[500px] animate-fade-in">
            <div className="relative overflow-hidden rounded-xl border border-border bg-card shadow-[0_24px_60px_-28px_hsl(var(--primary)/0.30)] dark:border-primary/25 dark:shadow-[0_0_0_1px_hsl(var(--primary)/0.08),0_24px_60px_-20px_hsl(var(--primary)/0.35)]">
              {/* Dark-theme gradient top edge */}
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-primary via-accent to-primary opacity-0 dark:opacity-100"
              />
              <div className="p-8 sm:p-10 [&_input]:h-12 [&_input]:rounded-md [&_select]:h-12 [&_select]:rounded-md">
                <div className="mb-6 space-y-1.5">
                  <h2 className="font-display text-[26px] font-bold tracking-tight text-foreground">
                    {title}
                  </h2>
                  {subtitle && (
                    <p className="text-[15px] leading-relaxed text-muted-foreground">{subtitle}</p>
                  )}
                </div>

                {children}
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* ── Footer ────────────────────────────────────────────────────────── */}
      <footer className="relative z-10 border-t border-border">
        <div className="mx-auto flex max-w-[1600px] flex-col items-center gap-3 px-6 sm:px-10 xl:px-12 2xl:px-16 py-4 text-[13px] text-muted-foreground md:flex-row md:justify-between">
          <span className="flex items-center gap-2 font-medium text-foreground/80">
            <span className="h-2 w-2 rounded-full bg-success" />
            System Operational
          </span>

          <span className="flex items-center gap-2.5 select-none">
            <span className="font-medium text-foreground/80">Developed &amp; Managed by</span>
            <CmtiLogo variant="auto" height="h-6" />
          </span>

          <span className="text-center md:text-right">
            &copy; {year} Central Manufacturing Technology Institute (CMTI). All rights reserved.
          </span>
        </div>
      </footer>
    </div>
  );
}
