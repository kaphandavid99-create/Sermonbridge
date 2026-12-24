"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Download, History, Search } from "lucide-react";
import { AppShell } from "../components/app-shell";
import { ScrollReveal } from "../components/scroll-reveal";

type Session = { id: string; title: string; started_at: string; ended_at: string | null; status: string; segment_count: number; scripture_count: number };
type SessionDetail = {
  session: Session;
  segments: Array<{ sequence_number: number; original_language: string; original_text: string; translated_text: string | null; timestamp: string }>;
  scriptures: Array<{ english_name: string; french_name: string; chapter_number: number; start_verse: number | null; end_verse: number | null; confidence_score: number }>;
};
type RecordingStatus = "checking" | "available" | "missing" | "unconfigured" | "unavailable";

export default function HistoryPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [query, setQuery] = useState("");
  const [details, setDetails] = useState<Record<string, SessionDetail>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [recordingStatus, setRecordingStatus] = useState<Record<string, RecordingStatus>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/sessions").then(async (response) => {
      if (!response.ok) throw new Error("Could not load sermon history.");
      return response.json();
    })    .then((data) => setSessions(data.sessions ?? [])).catch(() => setError("Could not load sermon history."));
  }, []);

  async function toggleDetails(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    if (!details[id]) {
      try {
        const response = await fetch(`/api/sessions/detail?id=${encodeURIComponent(id)}`);
        if (!response.ok) throw new Error("Could not load sermon details.");
        const detail = await response.json() as SessionDetail;
        setDetails((current) => ({ ...current, [id]: detail }));
      } catch {
        setError("Could not load the selected sermon transcript.");
        return;
      }
    }
    setRecordingStatus((current) => ({ ...current, [id]: "checking" }));
    try {
      const storageResponse = await fetch("/api/storage/status");
      if (!storageResponse.ok) throw new Error("Could not check audio recording availability.");
      const storage = await storageResponse.json() as { configured?: unknown; reachable?: unknown };
      if (storage.configured !== true) {
        setRecordingStatus((current) => ({ ...current, [id]: "unconfigured" }));
      } else if (storage.reachable !== true) {
        setRecordingStatus((current) => ({ ...current, [id]: "unavailable" }));
      } else {
        const recordingResponse = await fetch(`/api/sessions/recording?id=${encodeURIComponent(id)}`, { method: "HEAD" });
        setRecordingStatus((current) => ({
          ...current,
          [id]: recordingResponse.status === 204 ? "available" : recordingResponse.status === 404 ? "missing" : "unavailable",
        }));
      }
    } catch {
      setRecordingStatus((current) => ({ ...current, [id]: "unavailable" }));
    }
    setError("");
    setExpandedId(id);
  }

  async function exportData() {
    try {
      const allDetails = await Promise.all(sessions.map(async (session) => {
        if (details[session.id]) return details[session.id];
        const response = await fetch(`/api/sessions/detail?id=${encodeURIComponent(session.id)}`);
        if (!response.ok) throw new Error("Could not load all sermon details for export.");
        return response.json() as Promise<SessionDetail>;
      }));
      const text = allDetails.map((detail) => {
        const lines = [
          detail.session.title,
          `Started: ${detail.session.started_at}`,
          `Status: ${detail.session.status}`,
          "",
          "TRANSCRIPT",
          ...detail.segments.flatMap((segment) => [
            `[${segment.original_language.toUpperCase()}] ${segment.original_text}`,
            ...(segment.translated_text ? [`[TRANSLATION] ${segment.translated_text}`] : []),
          ]),
          "",
          "DETECTED SCRIPTURES",
          ...detail.scriptures.map((scripture) =>
            `${scripture.english_name} ${scripture.chapter_number}${scripture.start_verse ? `:${scripture.start_verse}${scripture.end_verse && scripture.end_verse !== scripture.start_verse ? `-${scripture.end_verse}` : ""}` : ""}`,
          ),
          "",
        ];
        return lines.join("\n");
      }).join("\n");
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "sermonbridge-history.txt";
      anchor.click();
      URL.revokeObjectURL(url);
      setError("");
    } catch {
      setError("Could not export sermon history. Please retry.");
    }
  }

  const filtered = sessions.filter((session) => session.title?.toLowerCase().includes(query.toLowerCase()));

  return (
    <AppShell>
      <ScrollReveal className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-[340px]"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search sermons" className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3 text-sm" /></div>
        <button onClick={exportData} disabled={!sessions.length} className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold disabled:opacity-50 sm:w-auto"><Download className="h-4 w-4" /> Export TXT</button>
      </ScrollReveal>
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      <ScrollReveal className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="hidden grid-cols-[minmax(0,1fr)_180px_140px] border-b border-slate-100 px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 sm:grid"><span>Service</span><span>Date</span><span>Status</span></div>
        {filtered.map((session) => (
          <div key={session.id} className="border-b border-slate-100 last:border-0">
            <button onClick={() => toggleDetails(session.id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-4 text-left text-sm hover:bg-slate-50 sm:grid-cols-[minmax(0,1fr)_180px_140px] sm:px-5">
              <span className="flex min-w-0 items-center gap-2 font-medium"><span className="truncate">{session.title}</span>{expandedId === session.id ? <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />}</span>
              <span className="text-right text-xs text-slate-500 sm:text-left sm:text-sm">{new Date(session.started_at).toLocaleDateString()}</span>
              <span className="col-span-2 text-xs text-slate-500 sm:col-span-1 sm:text-sm">{session.status}</span>
            </button>
            {expandedId === session.id && details[session.id] && (
              <div className="bg-slate-50 px-4 py-4 sm:px-5">
                <p className="mb-3 text-xs text-slate-500">{session.segment_count} transcript segments · {session.scripture_count} detected scriptures</p>
                <div className="space-y-3">
                  {details[session.id].segments.map((segment) => (
                    <div key={segment.sequence_number} className="border-l-2 border-slate-300 pl-3">
                      <p className="text-sm text-slate-700">{segment.original_text}</p>
                      {segment.translated_text && <p className="mt-1 text-sm text-slate-500">{segment.translated_text}</p>}
                    </div>
                  ))}
                  {details[session.id].segments.length === 0 && <p className="text-sm text-slate-400">No transcript segments were saved.</p>}
                </div>
                {details[session.id].scriptures.length > 0 && <p className="mt-4 text-xs text-slate-600">References: {details[session.id].scriptures.map((reference) => `${reference.english_name} ${reference.chapter_number}${reference.start_verse ? `:${reference.start_verse}` : ""}`).join(", ")}</p>}
                <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
                  <span className="text-xs font-medium text-slate-600">Audio recording</span>
                  {recordingStatus[session.id] === "checking" && <span className="text-xs text-slate-400">Checking recording…</span>}
                  {recordingStatus[session.id] === "available" && (
                    <a href={`/api/sessions/recording?id=${encodeURIComponent(session.id)}`} className="text-xs font-semibold text-emerald-800 underline">
                      Download audio
                    </a>
                  )}
                  {recordingStatus[session.id] === "missing" && <span className="text-xs text-slate-400">No audio recording was saved for this sermon.</span>}
                  {recordingStatus[session.id] === "unconfigured" && <span className="text-xs text-slate-400">Audio recording storage is not available.</span>}
                  {recordingStatus[session.id] === "unavailable" && <span className="text-xs text-amber-700">We could not check the audio recording. Try again later.</span>}
                </div>
              </div>
            )}
          </div>
        ))}
        {filtered.length === 0 && <div className="grid min-h-[280px] place-items-center text-center"><div><History className="mx-auto h-6 w-6 text-slate-300" /><p className="mt-3 text-sm font-medium text-slate-600">No sermon history</p><p className="mt-1 text-xs text-slate-400">Your sermon history will appear here when services are available.</p></div></div>}
      </ScrollReveal>
    </AppShell>
  );
}
