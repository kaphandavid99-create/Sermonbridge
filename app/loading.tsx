"use client";

import { usePathname } from "next/navigation";
import { PageLoadingSkeleton, ProjectorLoadingSkeleton } from "./components/page-loading-skeleton";

const navigationItems = Array.from({ length: 9 });

function SidebarSkeleton() {
  return (
    <aside aria-hidden="true" className="fixed inset-y-0 left-0 z-40 hidden w-[264px] flex-col bg-[#10251e] px-6 pt-6 lg:flex">
      <div className="flex h-[96px] items-center gap-3.5 border-b border-white/[0.08]">
        <div className="motion-safe:animate-pulse motion-reduce:animate-none h-11 w-11 rounded-[15px] bg-white/15" />
        <div className="flex-1">
          <div className="motion-safe:animate-pulse motion-reduce:animate-none h-5 w-32 rounded bg-white/15" />
          <div className="motion-safe:animate-pulse motion-reduce:animate-none mt-2 h-2 w-24 rounded bg-white/10" />
        </div>
      </div>
      <div className="motion-safe:animate-pulse motion-reduce:animate-none mt-8 h-3 w-28 rounded bg-white/10" />
      <div className="mt-4 space-y-2">
        {navigationItems.map((_, index) => (
          <div key={index} className={`flex h-[46px] items-center gap-3.5 rounded-xl px-3.5 ${index === 0 ? "bg-white/[0.08]" : ""}`}>
            <div className="motion-safe:animate-pulse motion-reduce:animate-none h-4 w-4 rounded bg-white/15" />
            <div className={`motion-safe:animate-pulse motion-reduce:animate-none h-3 rounded bg-white/15 ${index % 2 ? "w-24" : "w-32"}`} />
          </div>
        ))}
      </div>
    </aside>
  );
}

export default function Loading() {
  const pathname = usePathname() ?? "/";

  if (pathname.startsWith("/projector")) return <ProjectorLoadingSkeleton />;

  return (
    <div className="min-h-screen bg-[var(--app-background)] text-[var(--app-foreground)]">
      <SidebarSkeleton />
      <main className="min-h-screen min-w-0 lg:ml-[264px]">
        <header aria-hidden="true" className="sticky top-0 z-30 flex min-h-[76px] items-center justify-between gap-3 border-b border-[var(--app-border)] bg-[var(--app-header)]/95 px-4 py-3 backdrop-blur-md sm:px-6 lg:min-h-[88px] lg:px-9">
          <div className="flex min-w-0 items-center gap-3">
            <div className="motion-safe:animate-pulse motion-reduce:animate-none h-10 w-10 rounded-xl bg-[var(--app-border)] lg:hidden" />
            <div>
              <div className="motion-safe:animate-pulse motion-reduce:animate-none h-2 w-36 rounded bg-[var(--app-border)]" />
              <div className="motion-safe:animate-pulse motion-reduce:animate-none mt-2 h-6 w-40 rounded bg-[var(--app-border)]" />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="motion-safe:animate-pulse motion-reduce:animate-none hidden h-10 w-36 rounded-full bg-[var(--app-border)] sm:block" />
            <div className="motion-safe:animate-pulse motion-reduce:animate-none h-10 w-10 rounded-full bg-[var(--app-border)]" />
            <div className="motion-safe:animate-pulse motion-reduce:animate-none hidden h-10 w-24 rounded-full bg-[var(--app-border)] sm:block" />
          </div>
        </header>
        <div className="min-w-0 p-4 sm:p-6 lg:p-9">
          <PageLoadingSkeleton pathname={pathname} />
        </div>
      </main>
    </div>
  );
}
