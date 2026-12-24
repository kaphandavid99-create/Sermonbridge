"use client";

import { useEffect, useState } from "react";
import { Database, Radio, Wifi } from "lucide-react";
import { AppShell } from "../components/app-shell";
import { ScrollReveal } from "../components/scroll-reveal";

export default function MonitoringPage() {
  const [status, setStatus] = useState<Record<string, number | string> | null>(null);
  const [online, setOnline] = useState(false);
  const [providers, setProviders] = useState<{ deepgram?: boolean } | null>(null);

  useEffect(() => {
    fetch("/api/status").then((response) => response.json()).then((data) => {
      setStatus(data);
      setProviders(data.providers ?? null);
    }).catch(() => {
      setStatus(null);
      setProviders(null);
    });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setOnline(navigator.onLine), 0);
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <AppShell>
      <ScrollReveal className="grid grid-cols-1 gap-4 min-[520px]:grid-cols-2 xl:grid-cols-3 sm:gap-5">
        {([
          { label: "Sermon history", value: status?.database === "available" ? "Ready" : status?.database ?? "Checking", Icon: Database },
          { label: "Internet", value: online ? "Online" : "Offline", Icon: Wifi },
          { label: "Speech recognition", value: providers?.deepgram ? "Live transcription ready" : "Built-in recognition", Icon: Radio },
        ]).map(({ label, value, Icon }) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between"><span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">{label}</span><Icon className="h-4 w-4 text-slate-400" /></div>
            <p className="mt-5 text-lg font-semibold">{String(value)}</p>
          </div>
        ))}
      </ScrollReveal>
      <ScrollReveal className="mt-4 rounded-xl border border-slate-200 bg-white p-4 sm:mt-5 sm:p-6">
        <h2 className="text-sm font-semibold">Local resources</h2>
        <div className="mt-5 grid grid-cols-1 gap-3 min-[520px]:grid-cols-3 sm:gap-4">
          <div className="rounded-lg bg-slate-50 p-4"><p className="text-xs text-slate-400">Bible books</p><p className="mt-2 text-xl font-semibold">{status?.bookCount ?? "—"}</p></div>
          <div className="rounded-lg bg-slate-50 p-4"><p className="text-xs text-slate-400">Installed verse texts</p><p className="mt-2 text-xl font-semibold">{status?.verseCount ?? "—"}</p></div>
          <div className="rounded-lg bg-slate-50 p-4"><p className="text-xs text-slate-400">Service status</p><p className="mt-2 text-xl font-semibold">{status?.database && !String(status.database).includes("unavailable") ? "Ready" : "Checking"}</p></div>
        </div>
      </ScrollReveal>
    </AppShell>
  );
}
