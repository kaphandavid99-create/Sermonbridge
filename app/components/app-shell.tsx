"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { useEffect, useState } from "react";
import {
  Activity,
  BookOpen,
  ChevronRight,
  CircleGauge,
  Images,
  Menu,
  History,
  Mic2,
  MonitorUp,
  Moon,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { PwaInstallButton } from "./pwa-install-button";

const navItems = [
  { href: "/", label: "Overview", icon: CircleGauge },
  { href: "/live", label: "Live Sermon", icon: Mic2 },
  { href: "/bible", label: "Bible Library", icon: BookOpen },
  { href: "/projector", label: "Projector", icon: MonitorUp },
  { href: "/media", label: "Media Library", icon: Images },
  { href: "/history", label: "Sermon History", icon: History },
  { href: "/audio", label: "Audio", icon: SlidersHorizontal },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/monitoring", label: "System", icon: Activity },
];

const OPEN_OUTPUT_EVENT = "sermonbridge-open-projector-output";
const STATUS_EVENT = "sermonbridge-projector-output-status";
const THEME_STORAGE_KEY = "sermonbridge-color-theme";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isOffline = useOffline();
  const [dateLabel, setDateLabel] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [projectorStatus, setProjectorStatus] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [platformLogo, setPlatformLogo] = useState<string | null>(null);
  useEffect(() => {
    for (const item of navItems) router.prefetch(item.href);
  }, [router]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDateLabel(new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const syncWhenOnline = async () => {
      try {
        const response = await fetch("/api/sync", { method: "POST" });
        if (!response.ok) throw new Error("Offline sermon data could not sync to Neon.");
      } catch (error) {
        console.error("Sermon Bridge sync failed.", error);
      }
    };
    void syncWhenOnline();
    window.addEventListener("online", syncWhenOnline);
    return () => window.removeEventListener("online", syncWhenOnline);
  }, []);
  useEffect(() => {
    const updateProjectorStatus = (event: Event) => {
      setProjectorStatus((event as CustomEvent<string>).detail);
    };
    window.addEventListener(STATUS_EVENT, updateProjectorStatus);
    return () => window.removeEventListener(STATUS_EVENT, updateProjectorStatus);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    }, 0);
    const syncTheme = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      const nextTheme = event.newValue === "dark" ? "dark" : "light";
      document.documentElement.dataset.theme = nextTheme;
      setTheme(nextTheme);
    };
    window.addEventListener("storage", syncTheme);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", syncTheme);
    };
  }, []);
  useEffect(() => {
    let active = true;
    const loadBranding = async () => {
      try {
        const response = await fetch("/api/branding", { cache: "no-store" });
        if (!response.ok) throw new Error("Could not load platform branding.");
        const data = await response.json() as { logoUrl?: unknown };
        if (active) setPlatformLogo(typeof data.logoUrl === "string" ? data.logoUrl : null);
      } catch (error) {
        console.error("Could not load Sermon Bridge branding.", error);
      }
    };
    const loadAdminAccess = async () => {
      try {
        const response = await fetch("/api/admin/session", { cache: "no-store" });
        if (!response.ok) {
          if (active) setIsSuperAdmin(false);
          if (response.status !== 401 && response.status !== 403 && response.status !== 503) {
            throw new Error("Could not check super-admin access.");
          }
          return;
        }
        const data = await response.json() as { isAdmin?: unknown };
        if (active) setIsSuperAdmin(data.isAdmin === true);
      } catch (error) {
        console.error("Could not check super-admin access.", error);
      }
    };
    void loadBranding();
    void loadAdminAccess();
    window.addEventListener("sermonbridge-branding-updated", loadBranding);
    return () => {
      active = false;
      window.removeEventListener("sermonbridge-branding-updated", loadBranding);
    };
  }, []);
  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = nextTheme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch (error) {
      console.error("Sermon Bridge could not save the color theme preference.", error);
    }
    setTheme(nextTheme);
  }
  const visibleNavItems = isSuperAdmin
    ? [...navItems, { href: "/admin", label: "Super Admin", icon: ShieldCheck }]
    : navItems;
  const pageTitle = pathname.startsWith("/admin") ? "Super Admin" : visibleNavItems.find((item) =>
    item.href === "/" ? pathname === "/" : pathname.startsWith(item.href),
  )?.label ?? "Sermon Bridge";

  return (
    <div className="app-shell min-h-screen bg-[var(--app-background)] text-[var(--app-foreground)]">
      {mobileNavOpen && (
        <button
          aria-label="Close navigation menu"
          className="fixed inset-0 z-40 bg-[#10251e]/55 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-[min(84vw,292px)] flex-col isolate overflow-x-hidden overflow-y-auto border-r border-white/[0.06] bg-[#10251e] text-slate-200 transition-transform duration-200 lg:w-[264px] lg:translate-x-0 ${
        mobileNavOpen ? "translate-x-0" : "-translate-x-full"
      }`}>
        <Image
          src="/sidebar-chapel.jpg"
          alt=""
          fill
          loading="eager"
          unoptimized
          sizes="(max-width: 292px) 84vw, 264px"
          className="z-0 object-cover object-center"
        />
        <div aria-hidden="true" className="absolute inset-0 z-10 bg-gradient-to-b from-[#10251e]/75 via-[#10251e]/68 to-[#10251e]/82" />
        <div className="relative z-20 flex min-h-full flex-col">
        <div className="flex h-[96px] shrink-0 items-center gap-3.5 border-b border-white/[0.08] px-6">
          <div className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[15px] bg-[#ffffff] shadow-[0_6px_20px_rgba(0,0,0,0.16)]">
            {platformLogo
              ? <Image src={platformLogo} alt="Sermon Bridge logo" fill unoptimized sizes="48px" className="object-contain p-1" />
              : <Image src="/logo.jpeg" alt="Sermon Bridge logo" fill unoptimized sizes="48px" className="object-contain p-0.5" />}
          </div>
          <div>
            <div className="editorial-heading text-[20px] leading-none text-[#fbf8ee]">Sermon Bridge</div>
            <div className="mt-2 text-[9px] font-semibold uppercase tracking-[0.22em] text-[#aebcaf]">The sanctuary desk</div>
          </div>
        </div>

        <div className="px-6 pb-2 pt-7 text-[9px] font-bold uppercase tracking-[0.2em] text-[#7f9486]">Your workspace</div>
        <nav className="flex-1 space-y-1 px-3">
          {visibleNavItems.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileNavOpen(false)}
                className={`group relative flex h-[46px] items-center gap-3.5 rounded-xl px-3.5 text-[14px] font-medium transition-colors ${
                  active
                    ? "bg-[#294239] text-[#fffdf7] shadow-[inset_0_0_0_1px_rgba(226,211,172,0.08)] before:absolute before:inset-y-3 before:left-0 before:w-[2px] before:rounded-full before:bg-[#d6bd86]"
                    : "text-[#aab7ad] hover:bg-white/[0.045] hover:text-[#fffdf7]"
                }`}
              >
                <Icon className={`h-[17px] w-[17px] transition-colors ${active ? "text-[#dfc78f]" : "text-[#82968a] group-hover:text-[#cad4cb]"}`} strokeWidth={1.8} />
                <span className="flex-1">{item.label}</span>
                {active && <ChevronRight className="h-3.5 w-3.5 text-[#bdc8bc]" />}
              </Link>
            );
          })}
        </nav>
        <PwaInstallButton />
        <div className="mt-auto shrink-0 border-t border-white/[0.08] px-5 py-5">
          <div className="flex items-center justify-center gap-3">
            <span className="shrink-0 text-[9px] font-semibold uppercase tracking-[0.16em] text-[#aebcaf]">Powered by</span>
            <div className="relative h-8 w-[112px] shrink-0 overflow-hidden rounded-md bg-[#020b1a]">
              <Image src="/brand.jpeg" alt="Gaveware logo" fill unoptimized sizes="112px" className="object-contain" />
            </div>
          </div>
        </div>
        </div>
      </aside>

      <main className="min-h-screen min-w-0 lg:ml-[264px]">
        <header className="sticky top-0 z-30 flex min-h-[76px] items-center justify-between gap-3 border-b border-[var(--app-border)] bg-[var(--app-header)]/95 px-4 py-3 backdrop-blur-md sm:px-6 lg:min-h-[88px] lg:px-9">
          <div className="flex min-w-0 items-center gap-3">
            <button
              aria-label="Open navigation menu"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen(true)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-muted)] transition hover:bg-[var(--app-surface-muted)] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[9px] font-bold uppercase tracking-[0.2em] text-[var(--app-muted)]">SERMON BRIDGE<span className="mx-1.5 hidden text-[#c5a56a] sm:inline">/ YOUR WORKSPACE</span></div>
              <h1 className="editorial-heading mt-1 truncate text-[18px] leading-tight text-[var(--app-foreground)] sm:text-[25px]">{pageTitle}</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 sm:gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.dispatchEvent(new Event(OPEN_OUTPUT_EVENT))}
                aria-label="Open audience-only projector output"
                title="Open the audience-only projector on an external display"
                className="inline-flex h-9 w-9 items-center justify-center gap-2 rounded-full border border-[var(--app-border)] bg-[var(--app-surface)] px-0 text-[10px] font-semibold text-[var(--app-muted)] transition hover:bg-[var(--app-surface-muted)] sm:h-10 sm:w-auto sm:justify-start sm:px-3"
              >
                <MonitorUp className="h-4 w-4" />
                <span className="hidden sm:inline">Projector output</span>
              </button>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--app-muted)] transition hover:bg-[var(--app-surface-muted)] sm:h-10 sm:w-10"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <div className="hidden items-center gap-2 rounded-full border border-[var(--app-border)] bg-[var(--app-surface)] px-3.5 py-2 text-[10px] font-semibold text-[var(--app-muted)] sm:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[#7eaa85]" />
              {dateLabel || "Today"}
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-full border border-[#d9c99f] bg-[#eee6d4] text-[10px] font-bold tracking-wide text-[#395041] sm:h-10 sm:w-10">SB</div>
          </div>
        </header>
        {isOffline && (
          <p role="status" aria-live="polite" className="mx-4 mt-4 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] px-3 py-2 text-[11px] text-[var(--app-muted)] sm:mx-6 lg:mx-9">
            You’re offline. Cached page content is available where possible; requests that need the server will retry when you reconnect.
          </p>
        )}
        {projectorStatus && (
          <p role="status" aria-live="polite" className="mx-4 mt-4 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-[11px] text-[var(--app-muted)] sm:mx-6 lg:mx-9">
            {projectorStatus}
          </p>
        )}
        <div className="min-w-0 p-4 sm:p-6 lg:p-9">{children}</div>
      </main>
    </div>
  );
}
