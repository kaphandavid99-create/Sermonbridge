"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  AudioLines,
  BookOpen,
  Clock3,
  Languages,
  Mic,
  MonitorUp,
  ShieldCheck,
} from "lucide-react";
import { AppShell } from "./components/app-shell";
import { HeroBackground } from "./components/hero-background";
import { GoldenTypographyAnimation } from "./components/golden-typography-animation";
import { ScrollReveal } from "./components/scroll-reveal";

type DashboardSession = {
  id: string;
  title: string | null;
  started_at: string;
  ended_at: string | null;
  status: string;
  segment_count: number;
  translated_count: number;
  scripture_count: number;
};

function getSessionDurationMs(session: DashboardSession) {
  if (!session.ended_at) return 0;
  const startedAt = Date.parse(session.started_at);
  const endedAt = Date.parse(session.ended_at);
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt)) return 0;
  return Math.max(0, endedAt - startedAt);
}

function getLocalDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatSessionDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function formatMetricValue(value: number, fractionDigits: number) {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

function AnimatedMetric({
  value,
  active,
  reduceMotion,
}: {
  value: string;
  active: boolean;
  reduceMotion: boolean | null;
}) {
  const [animation, setAnimation] = useState<{ target: number; displayValue: string } | null>(null);
  const target = Number(value.replace(/,/g, ""));
  const fractionDigits = (value.split(".")[1] ?? "").length;

  useEffect(() => {
    if (!active || !Number.isFinite(target) || reduceMotion) return;

    const startValue = target > 0 ? Math.min(1, target) : 0;
    const duration = 850;
    let startTime: number | undefined;
    let frame = 0;

    const tick = (timestamp: number) => {
      if (startTime === undefined) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / duration, 1);
      const easedProgress = 1 - Math.pow(1 - progress, 3);
      const currentValue = startValue + (target - startValue) * easedProgress;
      setAnimation({ target, displayValue: formatMetricValue(currentValue, fractionDigits) });
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [active, fractionDigits, reduceMotion, target]);

  const startValue = target > 0 ? Math.min(1, target) : 0;
  const displayValue = !active || !Number.isFinite(target) || reduceMotion
    ? value
    : animation?.target === target
      ? animation.displayValue
      : formatMetricValue(startValue, fractionDigits);

  return <span>{displayValue}</span>;
}

export default function Home() {
  const shouldReduceMotion = useReducedMotion();
  const chartsRef = useRef<HTMLElement | null>(null);
  const chartsAreVisible = useInView(chartsRef, { once: true, amount: 0.15 });
  const [sessions, setSessions] = useState<DashboardSession[]>([]);
  const [dashboardLoaded, setDashboardLoaded] = useState(false);
  const [dashboardError, setDashboardError] = useState("");
  const [dashboardDate, setDashboardDate] = useState<Date | null>(null);

  useEffect(() => {
    let active = true;
    const loadSessions = async () => {
      try {
        const response = await fetch("/api/sessions");
        if (!response.ok) throw new Error("Could not load sermon metrics.");
        const data = await response.json() as { sessions?: DashboardSession[] };
        if (!active) return;
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
        setDashboardError("");
        setDashboardDate(new Date());
        setDashboardLoaded(true);
      } catch {
        if (!active) return;
        setDashboardError("Service metrics could not be loaded.");
        setDashboardDate(new Date());
        setDashboardLoaded(true);
      }
    };
    void loadSessions();
    const interval = window.setInterval(() => void loadSessions(), 30_000);
    window.addEventListener("focus", loadSessions);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", loadSessions);
    };
  }, []);

  const completedSessions = sessions.filter((session) => session.status === "completed");
  const processedSessionCount = sessions.filter((session) => session.segment_count > 0).length;
  const transcriptionHours = completedSessions.reduce((total, session) => total + getSessionDurationMs(session), 0) / 3_600_000;
  const scriptureCount = sessions.reduce((total, session) => total + (session.scripture_count || 0), 0);
  const translationCount = sessions.reduce((total, session) => total + (session.translated_count || 0), 0);
  const weekDays = dashboardDate ? Array.from({ length: 7 }, (_, index) => {
    const date = new Date(dashboardDate);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (6 - index));
    const key = getLocalDateKey(date);
    const daySessions = completedSessions.filter((session) => {
      const startedAt = new Date(session.started_at);
      return !Number.isNaN(startedAt.getTime()) && getLocalDateKey(startedAt) === key;
    });
    const dayTranslations = sessions
      .filter((session) => {
        const startedAt = new Date(session.started_at);
        return !Number.isNaN(startedAt.getTime()) && getLocalDateKey(startedAt) === key;
      })
      .reduce((total, session) => total + (session.translated_count || 0), 0);
    return {
      key,
      label: date.toLocaleDateString([], { weekday: "narrow" }),
      translations: dayTranslations,
      durationMs: daySessions.reduce((total, session) => total + getSessionDurationMs(session), 0),
    };
  }) : [];
  const maxDailyTranslations = Math.max(1, ...weekDays.map((day) => day.translations));
  const maxDailyDuration = Math.max(1, ...weekDays.map((day) => day.durationMs));
  const weeklyTranslations = weekDays.reduce((total, day) => total + day.translations, 0);
  const weeklyTranscriptionHours = weekDays.reduce((total, day) => total + day.durationMs, 0) / 3_600_000;
  const recentSessions = sessions.slice(0, 4);
  const metricValue = (value: string) => dashboardLoaded ? (dashboardError ? "—" : value) : "—";
  const metrics = [
    ["Sermons processed", metricValue(processedSessionCount.toLocaleString()), Clock3],
    ["Transcription hours", metricValue(transcriptionHours.toFixed(2)), AudioLines],
    ["Scriptures detected", metricValue(scriptureCount.toLocaleString()), BookOpen],
    ["Translations completed", metricValue(translationCount.toLocaleString()), Languages],
  ] as const;

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1440px]">
        <ScrollReveal>
        <section className="relative isolate overflow-hidden rounded-[26px] bg-[#f7f5ea] px-4 py-6 text-[#26392e] shadow-[0_22px_55px_rgba(27,45,36,0.12)] sm:px-9 sm:py-9 lg:px-12 lg:py-11">
          <HeroBackground />
          <GoldenTypographyAnimation />
          <div className="relative z-30 grid items-center gap-9 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)] lg:gap-12">
            <div className="max-w-[620px]">
              <h2 className="editorial-heading [text-shadow:0_2px_5px_rgba(0,0,0,0.75)] text-[clamp(2rem,7.8vw,3rem)] leading-[1.08] text-white sm:text-[48px] lg:text-[54px]">
                A clearer word.
                <br />
                <span className="text-[#f0d99e]">In every language.</span>
              </h2>
              <p className="mt-4 max-w-[480px] text-[13px] leading-6 text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.9)] sm:text-sm sm:leading-7">
                The tools behind a more connected service let you listen, translate, and bring scripture to the screen from one calm workspace.
              </p>
              <div className="mt-7 flex flex-col gap-3 min-[480px]:flex-row">
                <Link href="/live" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#e1c98f] px-5 text-xs font-bold text-[#1a3529] transition hover:bg-[#ecd8a5]">
                  <Mic className="h-4 w-4" /> Start a live service
                </Link>
                <Link href="/bible" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/[0.45] bg-black/25 px-5 text-xs font-semibold text-white transition hover:bg-black/40">
                  <BookOpen className="h-4 w-4" /> Explore the Bible
                </Link>
              </div>
            </div>
          </div>
        </section>
        </ScrollReveal>

        <section aria-label="Service metrics" className="mt-5 grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 xl:grid-cols-4 sm:gap-4">
          {metrics.map(([label, value, Icon], index) => (
            <ScrollReveal key={label} delay={index * 0.08} className="rounded-2xl border border-[#e7e3d8] bg-[#fffefa] p-4 shadow-[0_4px_16px_rgba(34,48,38,0.025)] sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9px] font-bold uppercase tracking-[0.13em] text-[#858b80] sm:text-[10px]">{label}</span>
                <div className={`grid h-9 w-9 place-items-center rounded-xl ${index === 0 ? "bg-[#f1ebdc] text-[#9c804e]" : "bg-[#edf1ea] text-[#5b7561]"}`}><Icon className="h-[17px] w-[17px]" strokeWidth={1.8} /></div>
              </div>
              <div className="mt-4 text-[29px] font-semibold tracking-[-0.06em] text-[#23372c]">
                <AnimatedMetric value={value} active={dashboardLoaded && !dashboardError} reduceMotion={shouldReduceMotion} />
              </div>
              <div className="mt-1 text-[10px] text-[#a3a59b]">
                {label === "Sermons processed" ? "Sessions with transcripts"
                  : label === "Transcription hours" ? "From completed sessions"
                    : label === "Scriptures detected" ? "Saved sermon references"
                      : "Segments with saved translations"}
              </div>
            </ScrollReveal>
          ))}
        </section>

        <ScrollReveal>
        <section className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-[1.25fr_0.75fr] sm:gap-5">
          <div className="overflow-hidden rounded-2xl border border-[#e7e3d8] bg-[#fffefa]">
            <div className="flex items-center justify-between border-b border-[#efede5] px-5 py-4 sm:px-6">
              <div>
                <h3 className="text-[13px] font-semibold text-[#26392e]">Recent service activity</h3>
                <p className="mt-1 text-[10px] text-[#92978d]">Your latest moments, all in one place</p>
              </div>
              <Link href="/history" className="flex items-center gap-1.5 text-[10px] font-bold text-[#667768] transition hover:text-[#203b2e]">View history <ArrowRight className="h-3.5 w-3.5" /></Link>
            </div>
            <div className="min-h-[205px] px-5 py-5 sm:px-6">
              {dashboardError ? (
                <div className="grid min-h-[165px] place-items-center text-center text-xs text-red-700">{dashboardError}</div>
              ) : !dashboardLoaded ? (
                <div className="grid min-h-[165px] place-items-center text-center text-xs text-[#969a90]">Loading service activity…</div>
              ) : recentSessions.length === 0 ? (
                <div className="grid min-h-[165px] place-items-center px-2 text-center">
                  <div>
                    <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#f2efe5] text-[#9d8b63]"><Clock3 className="h-5 w-5" strokeWidth={1.7} /></div>
                    <p className="mt-4 text-[13px] font-semibold text-[#334238]">Your first service is waiting</p>
                    <p className="mt-1.5 text-[11px] leading-5 text-[#969a90]">Start a live session and its transcript and translation totals will appear here.</p>
                    <Link href="/live" className="mt-4 inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-[#597360] hover:text-[#203b2e]">Begin a session <ArrowRight className="h-3 w-3" /></Link>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {recentSessions.map((session) => (
                    <div key={session.id} className="flex items-center gap-3 rounded-xl bg-[#faf9f4] px-3 py-3">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${session.status === "completed" ? "bg-[#78917a]" : "bg-[#c6a566]"}`} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-semibold text-[#334238]">{session.title?.trim() || "Untitled service"}</p>
                        <p className="mt-1 text-[10px] text-[#92978d]">
                          {session.segment_count} transcript segments · {session.translated_count} translated
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[10px] font-medium text-[#667768]">{session.status === "completed" ? "Completed" : "In progress"}</p>
                        <p className="mt-1 text-[9px] text-[#a3a59b]">{formatSessionDate(session.started_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#e7e3d8] bg-[#fffefa]">
            <div className="border-b border-[#efede5] px-5 py-4 sm:px-6">
              <h3 className="text-[13px] font-semibold text-[#26392e]">Your service, ready</h3>
              <p className="mt-1 text-[10px] text-[#92978d]">A quick check before you begin</p>
            </div>
            <div className="divide-y divide-[#f0eee7] px-5 sm:px-6">
              {([
                ["Microphone", "Check your device", Mic],
                ["Projector", "Not connected", MonitorUp],
                ["Speech engine", "Configure provider", AudioLines],
                ["Bible library", "Ready to search", ShieldCheck],
              ] as const).map(([label, status, Icon], index) => (
                <div key={label} className="flex min-h-[52px] items-center gap-3">
                  <span className={`grid h-7 w-7 place-items-center rounded-lg ${index === 3 ? "bg-[#edf2eb] text-[#68836c]" : "bg-[#f3f1e9] text-[#8b9287]"}`}><Icon className="h-3.5 w-3.5" strokeWidth={1.8} /></span>
                  <span className="flex-1 text-[11px] font-medium text-[#445248]">{label}</span>
                  <span className={`text-right text-[10px] ${index === 3 ? "text-[#69826c]" : "text-[#999d94]"}`}>{status}</span>
                </div>
              ))}
            </div>
            <Link href="/monitoring" className="flex items-center justify-between border-t border-[#efede5] px-5 py-3 text-[10px] font-semibold text-[#737f74] transition hover:bg-[#faf9f4] sm:px-6">
              System details <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
        </ScrollReveal>

        <ScrollReveal>
        <section ref={chartsRef} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
          <div className="rounded-2xl border border-[#e7e3d8] bg-[#fffefa] p-5 sm:p-6">
            <div className="flex items-center gap-2.5 text-[12px] font-semibold text-[#334238]"><Activity className="h-4 w-4 text-[#718a76]" /> Translation activity</div>
            <div className="mt-5 flex h-[88px] items-end justify-between gap-2 rounded-xl bg-[#faf9f4] px-3 pt-3">
              {weekDays.map((day, index) => (
                <div key={day.key} title={`${day.translations} translations`} className="flex h-full flex-1 flex-col items-center justify-end gap-2">
                  <div className="flex h-[54px] w-full items-end">
                    <span
                      aria-hidden="true"
                      className="block w-full rounded-t-md bg-[#8da38a] transition-[height] ease-out"
                      style={{
                        height: `${(chartsAreVisible && dashboardLoaded) || shouldReduceMotion ? (day.translations ? Math.max(12, day.translations / maxDailyTranslations * 100) : 4) : 0}%`,
                        transitionDuration: shouldReduceMotion ? "0ms" : "850ms",
                        transitionDelay: shouldReduceMotion ? "0ms" : `${index * 65}ms`,
                      }}
                    />
                  </div>
                  <span className="text-[9px] text-[#a3a59b]">{day.label}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[10px] text-[#999d94]">
              {dashboardError || (!dashboardLoaded ? "Loading translation activity…" : `${weeklyTranslations.toLocaleString()} translations from services started in the last 7 days`)}
            </p>
          </div>
          <div className="rounded-2xl border border-[#e7e3d8] bg-[#fffefa] p-5 sm:p-6">
            <div className="flex items-center gap-2.5 text-[12px] font-semibold text-[#334238]"><Clock3 className="h-4 w-4 text-[#9a8255]" /> Weekly rhythm</div>
            <div className="mt-6 flex items-end justify-between gap-2">
              {weekDays.map((day, index) => (
                <div key={day.key} title={`${(day.durationMs / 3_600_000).toFixed(2)} transcription hours`} className="flex flex-1 flex-col items-center gap-2">
                  <span className="flex h-[38px] w-full items-end overflow-hidden rounded-md border border-[#eeece4] bg-[#f8f7f2]">
                    <span
                      aria-hidden="true"
                      className="block w-full rounded-t-sm bg-[#c4ad78] transition-[height] ease-out"
                      style={{
                        height: `${(chartsAreVisible && dashboardLoaded) || shouldReduceMotion ? (day.durationMs ? Math.max(12, day.durationMs / maxDailyDuration * 100) : 4) : 0}%`,
                        transitionDuration: shouldReduceMotion ? "0ms" : "850ms",
                        transitionDelay: shouldReduceMotion ? "0ms" : `${index * 65}ms`,
                      }}
                    />
                  </span>
                  <span className="text-[9px] text-[#a3a59b]">{day.label}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[10px] text-[#999d94]">
              {dashboardError || (!dashboardLoaded ? "Loading weekly activity…" : `${weeklyTranscriptionHours.toFixed(2)} transcription hours this week`)}
            </p>
          </div>
        </section>
        </ScrollReveal>
      </div>
    </AppShell>
  );
}
