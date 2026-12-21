"use client";

type PageLoadingSkeletonProps = {
  pathname: string;
};

function SkeletonBlock({
  className = "",
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      aria-hidden="true"
      className={`motion-safe:animate-pulse motion-reduce:animate-none rounded-lg bg-[var(--app-border)] ${className}`}
      style={style}
    />
  );
}

function DarkSkeletonBlock({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`motion-safe:animate-pulse motion-reduce:animate-none rounded-lg bg-white/15 ${className}`}
    />
  );
}

function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 sm:p-6 ${className}`}>
      {children}
    </section>
  );
}

function OverviewSkeleton() {
  return (
    <>
      <section className="rounded-[26px] bg-[#17352b] px-6 py-8 sm:px-9 sm:py-10">
        <DarkSkeletonBlock className="h-10 w-3/4 max-w-[440px]" />
        <DarkSkeletonBlock className="mt-4 h-4 w-4/5 max-w-[460px]" />
        <div className="mt-7 flex gap-3">
          <DarkSkeletonBlock className="h-11 w-40 rounded-xl" />
          <DarkSkeletonBlock className="h-11 w-36 rounded-xl" />
        </div>
      </section>

      <div className="mt-5 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4 sm:gap-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Panel key={index}>
            <SkeletonBlock className="h-3 w-2/3" />
            <SkeletonBlock className="mt-5 h-8 w-1/2" />
            <SkeletonBlock className="mt-3 h-3 w-3/4" />
          </Panel>
        ))}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-[1.25fr_0.75fr] sm:gap-5">
        <Panel>
          <SkeletonBlock className="h-4 w-40" />
          <div className="mt-5 space-y-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="flex items-center gap-3 rounded-xl bg-[var(--app-surface-muted)] p-3">
                <SkeletonBlock className="h-2 w-2 rounded-full" />
                <div className="flex-1">
                  <SkeletonBlock className="h-3 w-2/3" />
                  <SkeletonBlock className="mt-2 h-3 w-1/2" />
                </div>
                <SkeletonBlock className="h-3 w-16" />
              </div>
            ))}
          </div>
        </Panel>
        <Panel>
          <SkeletonBlock className="h-4 w-36" />
          <div className="mt-5 space-y-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="flex items-center gap-3">
                <SkeletonBlock className="h-7 w-7 rounded-lg" />
                <SkeletonBlock className="h-3 flex-1" />
                <SkeletonBlock className="h-3 w-20" />
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
        {Array.from({ length: 2 }, (_, index) => (
          <Panel key={index}>
            <SkeletonBlock className="h-4 w-36" />
            <div className="mt-5 flex h-[88px] items-end justify-between gap-2 rounded-xl bg-[var(--app-surface-muted)] px-3 pt-3">
              {[34, 58, 42, 75, 50, 88, 63].map((height, barIndex) => (
                <SkeletonBlock key={barIndex} className="w-full flex-1 rounded-t-md" style={{ height: `${height}%` }} />
              ))}
            </div>
            <SkeletonBlock className="mt-4 h-3 w-3/4" />
          </Panel>
        ))}
      </div>
    </>
  );
}

function LiveSkeleton() {
  return (
    <div className="grid gap-5 xl:grid-cols-[1.05fr_0.95fr]">
      <Panel>
        <SkeletonBlock className="h-5 w-44" />
        <SkeletonBlock className="mt-5 h-12 w-full rounded-xl" />
        <SkeletonBlock className="mt-4 h-12 w-40 rounded-xl" />
        <SkeletonBlock className="mt-6 h-36 w-full rounded-xl" />
        <div className="mt-5 flex gap-3">
          <SkeletonBlock className="h-10 w-32 rounded-xl" />
          <SkeletonBlock className="h-10 w-28 rounded-xl" />
        </div>
      </Panel>
      <Panel>
        <SkeletonBlock className="h-5 w-36" />
        <div className="mt-5 space-y-4">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="space-y-2">
              <SkeletonBlock className="h-3 w-1/4" />
              <SkeletonBlock className={`h-3 ${index % 2 === 0 ? "w-5/6" : "w-2/3"}`} />
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function MediaSkeleton() {
  return (
    <>
      <section className="rounded-[26px] bg-[#17352b] px-6 py-8 sm:px-9 sm:py-10">
        <DarkSkeletonBlock className="h-8 w-48" />
        <DarkSkeletonBlock className="mt-4 h-4 w-4/5 max-w-[520px]" />
      </section>
      <Panel className="mt-5">
        <SkeletonBlock className="h-5 w-40" />
        <SkeletonBlock className="mt-4 h-12 w-full rounded-xl" />
        <div className="mt-4 flex gap-3">
          <SkeletonBlock className="h-10 w-32 rounded-xl" />
          <SkeletonBlock className="h-10 w-36 rounded-xl" />
        </div>
      </Panel>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Panel key={index}>
            <SkeletonBlock className="aspect-video w-full rounded-xl" />
            <SkeletonBlock className="mt-4 h-4 w-2/3" />
            <SkeletonBlock className="mt-3 h-3 w-1/2" />
          </Panel>
        ))}
      </div>
    </>
  );
}

function BibleSkeleton() {
  return (
    <>
      <section className="rounded-[24px] bg-[#17352b] px-6 py-7 sm:px-9 sm:py-9">
        <DarkSkeletonBlock className="h-3 w-36" />
        <DarkSkeletonBlock className="mt-5 h-10 w-4/5 max-w-[440px]" />
        <DarkSkeletonBlock className="mt-4 h-4 w-4/5 max-w-[460px]" />
      </section>
      <Panel className="mt-[-1px]">
        <SkeletonBlock className="h-3 w-32" />
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px_auto] sm:gap-3">
          <SkeletonBlock className="h-12 w-full rounded-xl" />
          <SkeletonBlock className="h-12 w-full rounded-xl" />
          <SkeletonBlock className="h-12 w-full rounded-xl" />
        </div>
        <SkeletonBlock className="mt-4 h-3 w-2/3" />
      </Panel>
      <div className="mt-6 grid min-h-[190px] place-items-center rounded-2xl border border-dashed border-[var(--app-border)] bg-[var(--app-surface-muted)] px-5">
        <div className="w-full max-w-[280px]">
          <SkeletonBlock className="mx-auto h-10 w-10 rounded-xl" />
          <SkeletonBlock className="mx-auto mt-4 h-4 w-3/4" />
          <SkeletonBlock className="mx-auto mt-2 h-3 w-full" />
        </div>
      </div>
      <Panel className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1">
          <SkeletonBlock className="h-4 w-48" />
          <SkeletonBlock className="mt-2 h-3 w-full max-w-[520px]" />
        </div>
        <SkeletonBlock className="h-10 w-32 rounded-xl" />
      </Panel>
    </>
  );
}

function SettingsSkeleton() {
  return (
    <div className="space-y-5">
      {Array.from({ length: 3 }, (_, sectionIndex) => (
        <Panel key={sectionIndex}>
          <SkeletonBlock className="h-5 w-44" />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {Array.from({ length: sectionIndex === 2 ? 2 : 4 }, (_, fieldIndex) => (
              <div key={fieldIndex}>
                <SkeletonBlock className="h-3 w-1/3" />
                <SkeletonBlock className="mt-2 h-11 w-full rounded-xl" />
              </div>
            ))}
          </div>
        </Panel>
      ))}
    </div>
  );
}

function GenericSkeleton() {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4 sm:gap-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Panel key={index}>
            <SkeletonBlock className="h-3 w-2/3" />
            <SkeletonBlock className="mt-5 h-8 w-1/2" />
          </Panel>
        ))}
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        {Array.from({ length: 2 }, (_, panelIndex) => (
          <Panel key={panelIndex}>
            <SkeletonBlock className="h-5 w-40" />
            <div className="mt-5 space-y-3">
              {Array.from({ length: 4 }, (_, rowIndex) => (
                <div key={rowIndex} className="flex items-center gap-3 rounded-xl bg-[var(--app-surface-muted)] p-3">
                  <SkeletonBlock className="h-8 w-8 rounded-lg" />
                  <div className="flex-1">
                    <SkeletonBlock className="h-3 w-2/3" />
                    <SkeletonBlock className="mt-2 h-3 w-1/2" />
                  </div>
                  <SkeletonBlock className="h-3 w-14" />
                </div>
              ))}
            </div>
          </Panel>
        ))}
      </div>
    </>
  );
}

export function PageLoadingSkeleton({ pathname }: PageLoadingSkeletonProps) {
  const isOverview = pathname === "/";
  const isLive = pathname.startsWith("/live");
  const isMedia = pathname.startsWith("/media");
  const isBible = pathname.startsWith("/bible");
  const isSettings = pathname.startsWith("/settings") || pathname.startsWith("/admin");
  const contentWidth = isBible ? "max-w-[1080px]" : "max-w-[1440px]";

  return (
    <div role="status" aria-busy="true" className={`mx-auto w-full ${contentWidth}`}>
      <span className="sr-only">Loading page content</span>
      {isOverview ? <OverviewSkeleton />
        : isLive ? <LiveSkeleton />
          : isMedia ? <MediaSkeleton />
            : isBible ? <BibleSkeleton />
            : isSettings ? <SettingsSkeleton />
              : <GenericSkeleton />}
    </div>
  );
}

export function ProjectorLoadingSkeleton() {
  return (
    <main
      role="status"
      aria-label="Loading projector"
      aria-busy="true"
      className="fixed inset-0 grid min-h-screen place-items-center overflow-hidden bg-[#101c17] p-5 sm:p-10"
    >
      <div className="w-full max-w-[1100px]">
        <div className="mx-auto mb-7 max-w-[300px] space-y-3">
          <DarkSkeletonBlock className="mx-auto h-3 w-1/3" />
          <DarkSkeletonBlock className="mx-auto h-5 w-2/3" />
        </div>
        <div className="grid aspect-video place-items-center rounded-[26px] border border-white/10 bg-white/[0.03]">
          <div className="w-3/4 space-y-4">
            <DarkSkeletonBlock className="mx-auto h-4 w-2/5" />
            <DarkSkeletonBlock className="mx-auto h-8 w-4/5" />
            <DarkSkeletonBlock className="mx-auto h-8 w-3/5" />
          </div>
        </div>
      </div>
    </main>
  );
}
