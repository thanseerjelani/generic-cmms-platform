import type { ReactNode } from 'react';

import { CmtiLogo, MaintOpsLogo } from '@/components/branding';
import { FloatingLabelsProvider } from '@/components/forms';
import RotatingText from '@/components/ui/RotatingText';
import ShapeGrid from '@/components/ui/ShapeGrid';
import TextType from '@/components/ui/TextType';

const HEADLINE_ROTATIONS = ['Managed.', 'Made Easy.', 'Optimised.', 'Smarter.'];

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  /** Interactive ShapeGrid on the left brand panel (login). */
  shapeGrid?: boolean;
  children: ReactNode;
}

/**
 * Split-screen authentication shell.
 * Left: dark brand panel (project navy + blue accents).
 * Right: light form panel.
 */
export function AuthLayout({
  title,
  subtitle,
  eyebrow = 'Secure Operations Portal',
  shapeGrid = false,
  children,
}: AuthLayoutProps) {
  const year = new Date().getFullYear();

  return (
    <div className="flex min-h-screen w-full bg-background">
      {/* ── Left brand panel ─────────────────────────────────────────────── */}
      <aside className="relative hidden w-[65%] flex-col overflow-hidden bg-[#0B1220] text-white lg:flex">
        {shapeGrid ? (
          <div className="pointer-events-auto absolute inset-0">
            <ShapeGrid
              shape="square"
              direction="diagonal"
              lineColor="#475569"
              hoverColor="#3B82F6"
              hoverFillColor="#1E3A8A"
              fillOpacity={0.22}
              cellSize={43}
              speed={0.45}
              tiltX={0}
              tiltY={0}
              rainbow={false}
              lineWidth={1.15}
              radius={1.6}
              trail={1.4}
              fade={0.35}
              glow={0.4}
              clickCascade
              intro
              opacity={0.85}
              backgroundColor="transparent"
            />
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.18]"
            style={{
              backgroundImage: `
                linear-gradient(rgba(148,163,184,0.18) 1px, transparent 1px),
                linear-gradient(90deg, rgba(148,163,184,0.18) 1px, transparent 1px)
              `,
              backgroundSize: '48px 48px',
              maskImage: 'radial-gradient(ellipse at 30% 40%, black 20%, transparent 75%)',
            }}
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 top-24 h-80 w-80 rounded-full bg-primary/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-10 right-10 h-72 w-72 rounded-full bg-primary/10 blur-3xl"
        />

        <div className="relative z-10 flex h-full flex-col px-10 py-8 xl:px-14 xl:py-10 2xl:px-16">
          <MaintOpsLogo variant="compact" size="lg" onDark className="gap-3.5" />

          <div className="flex flex-1 flex-col justify-center py-10">
            <h1 className="max-w-xl font-display text-4xl font-bold leading-[1.12] tracking-tight text-white xl:text-5xl 2xl:text-[3.25rem]">
              Maintenance,
              <br />
              <RotatingText
                texts={HEADLINE_ROTATIONS}
                effect="slide"
                direction="up"
                highlight={false}
                staggerFrom="first"
                staggerDuration={0.025}
                splitLevelClassName="overflow-hidden pb-0.5"
                rotationInterval={2500}
                mainClassName="inline-flex text-primary"
              />
              <br />
              Built for the plant floor.
            </h1>

            <p className="mt-5 max-w-lg text-base leading-relaxed text-slate-300 xl:text-lg">
              One operational system for preventive, condition-based, predictive and reactive
              maintenance.
            </p>
          </div>

          <div className="relative z-10 flex items-center justify-between gap-4 border-t border-white/10 pt-5">
            <div className="flex items-center gap-2.5 text-sm text-slate-300">
              <span className="font-medium">Developed &amp; Managed by</span>
              <CmtiLogo variant="white" height="h-6" />
            </div>
            <span className="text-xs text-slate-500">
              &copy; {year} CMTI
            </span>
          </div>
        </div>
      </aside>

      {/* ── Right form panel ─────────────────────────────────────────────── */}
      <section className="relative flex w-full flex-1 flex-col bg-card lg:w-[35%]">
        <div className="flex flex-1 flex-col justify-center px-6 py-12 sm:px-10 lg:px-10 xl:px-12">
          <div className="mx-auto w-full max-w-[420px] animate-fade-in">
            <div className="mb-8 lg:hidden">
              <MaintOpsLogo variant="compact" size="md" onDark={false} />
            </div>

            <p className="mb-3 font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary">
              {eyebrow}
            </p>

            <TextType
              as="h2"
              text={title}
              typingSpeed={55}
              initialDelay={120}
              pauseDuration={2000}
              deletingSpeed={35}
              deleteMode="backspace"
              typeEffect="fade"
              loop
              showCursor
              cursorStyle="bar"
              cursorGlide
              cursorColor="hsl(var(--primary))"
              className="font-display text-[1.75rem] font-bold tracking-tight text-foreground sm:text-[2rem]"
            />
            {subtitle && (
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                {subtitle}
              </p>
            )}

            <div className="mt-8 [&_input]:rounded-md [&_select]:rounded-md [&_textarea]:rounded-md">
              <FloatingLabelsProvider>{children}</FloatingLabelsProvider>
            </div>
          </div>
        </div>

        <div className="border-t border-border px-6 py-4 text-center text-xs text-muted-foreground lg:hidden">
          Developed &amp; Managed by CMTI · &copy; {year}
        </div>
      </section>
    </div>
  );
}
