"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Eye,
  LayoutGrid,
  MonitorUp,
  Music2,
  Trash2,
} from "lucide-react";
import { AppShell } from "../components/app-shell";
import { ScrollReveal } from "../components/scroll-reveal";
import {
  PRODUCER_CANDIDATE_EVENT,
  PRODUCER_MANUAL_STORAGE_KEY,
  isProducerScriptureCandidate as validateProducerScriptureCandidate,
} from "@/lib/producer-protocol.mjs";
import { PROJECTOR_THEMES, type ProjectorThemeId } from "@/lib/projector-themes";
import {
  buildSongSlides,
  CLEAR_SONG_COMMAND,
  CURRENT_SONG_STORAGE_KEY,
  getSongSectionStarts,
  readStoredSongs,
  SONG_AUTO_ADVANCE_STORAGE_KEY,
  SELECTED_SONG_STORAGE_KEY,
  SONG_COMMAND,
  SONG_SLIDE_COMMAND,
  SONG_STORAGE_KEY,
} from "@/lib/song-presentation.mjs";

type ProducerScriptureCandidate = {
  reference: {
    normalized: string;
  };
  translation: string;
  source?: string;
  lookupVersion?: string;
  copyright?: string;
  verses: Array<{ verse_number: number; content: string }>;
};

type StoredSegment = {
  id: string;
  sequenceNumber: number;
  original: string;
  translated: string;
  translationPending?: boolean;
};

type MediaItem = {
  id: string;
  filename: string;
  kind: "image" | "video";
};

type SongSection = {
  id: string;
  type: "verse" | "chorus" | "prechorus" | "bridge" | "outro";
  label: string;
  lines: string[];
};

type Song = {
  id: string;
  title: string;
  author: string;
  key: string;
  sections: SongSection[];
  createdAt: number;
  updatedAt: number;
};

function isCandidate(value: unknown): value is ProducerScriptureCandidate {
  return validateProducerScriptureCandidate(value);
}

function readStoredSegments() {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem("sermonbridge-live-segments") ?? "[]");
    if (!Array.isArray(parsed)) return [] as StoredSegment[];
    return parsed.filter((item): item is StoredSegment => {
      if (!item || typeof item !== "object") return false;
      const segment = item as Partial<StoredSegment>;
      return typeof segment.id === "string" &&
        typeof segment.sequenceNumber === "number" &&
        typeof segment.original === "string" &&
        typeof segment.translated === "string";
    }).slice(-12).reverse();
  } catch (error) {
    console.error("Could not read the live transcript for the producer console.", error);
    return [] as StoredSegment[];
  }
}

function readCurrentScripture() {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem("sermonbridge-current-scripture") ?? "null");
    return isCandidate(parsed) ? parsed : null;
  } catch (error) {
    console.error("Could not read the projected scripture for the producer console.", error);
    return null;
  }
}

export default function ProducerPage() {
  const [manualMode, setManualMode] = useState(false);
  const [candidates, setCandidates] = useState<ProducerScriptureCandidate[]>([]);
  const [currentScripture, setCurrentScripture] = useState<ProducerScriptureCandidate | null>(null);
  const [segments, setSegments] = useState<StoredSegment[]>([]);
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [songs, setSongs] = useState<Song[]>([]);
  const [selectedSongId, setSelectedSongId] = useState("");
  const [songSlideIndex, setSongSlideIndex] = useState(0);
  const [songAutoAdvance, setSongAutoAdvance] = useState(true);
  const [status, setStatus] = useState("Automatic projection is active");
  const [projectorTheme, setProjectorTheme] = useState<ProjectorThemeId>("cathedral");

  const selectedSong = useMemo(
    () => songs.find((song) => song.id === selectedSongId) ?? null,
    [selectedSongId, songs],
  );
  const songSlides = useMemo(
    () => selectedSong ? buildSongSlides(selectedSong) : [],
    [selectedSong],
  );
  const songSections = useMemo(
    () => selectedSong ? getSongSectionStarts(selectedSong) : [],
    [selectedSong],
  );

  const postProjectorCommand = useCallback((command: Record<string, unknown>) => {
    const channel = new BroadcastChannel("sermonbridge-projector");
    channel.postMessage(command);
    channel.close();
  }, []);

  const projectCandidate = useCallback((candidate: ProducerScriptureCandidate) => {
    if (candidate.source === "api.bible") {
      localStorage.removeItem("sermonbridge-current-scripture");
    } else {
      localStorage.setItem("sermonbridge-current-scripture", JSON.stringify(candidate));
    }
    window.dispatchEvent(new CustomEvent("sermonbridge-scripture", { detail: candidate }));
    postProjectorCommand({ type: "scripture", payload: candidate });
    setCurrentScripture(candidate);
    setStatus(`Projected ${candidate.reference.normalized}`);
  }, [postProjectorCommand]);

  const clearScripture = useCallback(() => {
    localStorage.removeItem("sermonbridge-current-scripture");
    postProjectorCommand({ type: "clear-scripture" });
    setCurrentScripture(null);
    setStatus("Scripture cleared");
  }, [postProjectorCommand]);

  const toggleManualMode = useCallback(() => {
    setManualMode((current) => {
      const next = !current;
      localStorage.setItem(PRODUCER_MANUAL_STORAGE_KEY, String(next));
      setStatus(next ? "Manual producer mode enabled" : "Automatic projection restored");
      return next;
    });
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setManualMode(localStorage.getItem(PRODUCER_MANUAL_STORAGE_KEY) === "true");
      setSegments(readStoredSegments());
      setCurrentScripture(readCurrentScripture());
      try {
        setSongs(readStoredSongs(localStorage) as Song[]);
      } catch (error) {
        console.error("Could not load saved songs for the producer console.", error);
      }
      setSelectedSongId(localStorage.getItem(SELECTED_SONG_STORAGE_KEY) ?? "");
      setSongAutoAdvance(localStorage.getItem(SONG_AUTO_ADVANCE_STORAGE_KEY) !== "false");
      const savedTheme = localStorage.getItem("sermonbridge-projector-theme");
      if (PROJECTOR_THEMES.some((theme) => theme.id === savedTheme)) {
        setProjectorTheme(savedTheme as ProjectorThemeId);
      }
    }, 0);

    const syncStorage = (event: StorageEvent) => {
      if (event.key === "sermonbridge-live-segments") setSegments(readStoredSegments());
      if (event.key === "sermonbridge-current-scripture") setCurrentScripture(readCurrentScripture());
      if (event.key === PRODUCER_MANUAL_STORAGE_KEY) {
        setManualMode(event.newValue === "true");
      }
      if (event.key === SONG_STORAGE_KEY) {
        try {
          setSongs(readStoredSongs(localStorage) as Song[]);
        } catch (error) {
          console.error("Could not sync saved songs for the producer console.", error);
        }
      }
      if (event.key === SELECTED_SONG_STORAGE_KEY) {
        setSelectedSongId(event.newValue ?? "");
      }
      if (event.key === SONG_AUTO_ADVANCE_STORAGE_KEY) {
        setSongAutoAdvance(event.newValue !== "false");
      }
    };
    window.addEventListener("storage", syncStorage);

    const channel = new BroadcastChannel("sermonbridge-projector");
    channel.onmessage = (event) => {
      if (event.data?.type !== PRODUCER_CANDIDATE_EVENT || !isCandidate(event.data.payload)) return;
      const candidate = event.data.payload;
      setCandidates((current) => [
        candidate,
        ...current.filter((item) => item.reference.normalized !== candidate.reference.normalized),
      ].slice(0, 8));
      setStatus(`Review ready: ${candidate.reference.normalized}`);
    };

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", syncStorage);
      channel.close();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadMedia = async () => {
      try {
        const response = await fetch("/api/media", { cache: "no-store" });
        if (!response.ok) throw new Error("Could not load media.");
        const data = await response.json() as { media?: MediaItem[] };
        if (active) setMediaItems((data.media ?? []).slice(0, 8));
      } catch (error) {
        console.error("Could not load media for the producer console.", error);
      }
    };
    void loadMedia();
    return () => {
      active = false;
    };
  }, []);

  function sendLayout(layout: "sermon" | "scripture" | "both" | "original") {
    postProjectorCommand({ type: "layout", payload: layout });
    localStorage.setItem("sermonbridge-projector-layout", layout);
    setStatus(`Layout changed to ${layout}`);
  }

  function sendTheme(themeId: ProjectorThemeId) {
    localStorage.setItem("sermonbridge-projector-theme", themeId);
    setProjectorTheme(themeId);
    postProjectorCommand({ type: "theme", payload: themeId });
    setStatus(`Theme changed to ${PROJECTOR_THEMES.find((theme) => theme.id === themeId)?.name ?? themeId}`);
  }

  function projectMedia(item: MediaItem) {
    postProjectorCommand({ type: "media", payload: item.id });
    if (item.kind === "video") postProjectorCommand({ type: "media-repeat", payload: "once" });
    setStatus(`Sent ${item.filename} to the projector`);
  }

  function clearMedia() {
    postProjectorCommand({ type: "clear-media" });
    setStatus("Media cleared");
  }

  function clearTranslations() {
    postProjectorCommand({ type: "clear-translations" });
    setStatus("Translations cleared");
  }

  function chooseSong(songId: string) {
    setSelectedSongId(songId);
    setSongSlideIndex(0);
    localStorage.setItem(SELECTED_SONG_STORAGE_KEY, songId);
  }

  function projectSong() {
    if (!selectedSong) return;
    localStorage.setItem(CURRENT_SONG_STORAGE_KEY, JSON.stringify(selectedSong));
    postProjectorCommand({
      type: SONG_COMMAND,
      payload: { song: selectedSong, slideIndex: 0 },
    });
    setSongSlideIndex(0);
    setStatus(`Showing ${selectedSong.title}`);
  }

  function sendSongSlide(index: number) {
    if (!selectedSong || index < 0 || index >= songSlides.length) return;
    setSongSlideIndex(index);
    postProjectorCommand({
      type: SONG_SLIDE_COMMAND,
      payload: { song: selectedSong, slideIndex: index },
    });
    setStatus(`${selectedSong.title} · Slide ${index + 1} of ${songSlides.length}`);
  }

  function clearSong() {
    localStorage.removeItem(CURRENT_SONG_STORAGE_KEY);
    postProjectorCommand({ type: CLEAR_SONG_COMMAND });
    setSongSlideIndex(0);
    setStatus("Song cleared");
  }

  function toggleSongAutoAdvance() {
    setSongAutoAdvance((current) => {
      const next = !current;
      localStorage.setItem(SONG_AUTO_ADVANCE_STORAGE_KEY, String(next));
      setStatus(next ? "Song auto-advance enabled" : "Song auto-advance paused");
      return next;
    });
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-5">
        <ScrollReveal>
          <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h1 className="text-lg font-semibold">Producer Console</h1>
                <p className="mt-1 text-xs text-slate-500">Review live scripture and control the projector without changing normal live behavior.</p>
              </div>
              <button
                type="button"
                onClick={toggleManualMode}
                aria-pressed={manualMode}
                className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-xs font-semibold transition ${
                  manualMode ? "border-amber-400 bg-amber-50 text-amber-950" : "border-slate-200 bg-slate-50 text-slate-700"
                }`}
              >
                <CircleDot className={`h-4 w-4 ${manualMode ? "text-amber-600" : "text-slate-400"}`} />
                <span>
                  <span className="block">Manual producer mode</span>
                  <span className="mt-1 block text-[10px] font-normal text-slate-500">{manualMode ? "Detected scripture waits for approval" : "Automatic projection is unchanged"}</span>
                </span>
              </button>
            </div>
            <p role="status" className="mt-4 text-xs text-slate-500">{status}</p>
          </section>
        </ScrollReveal>

        <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(340px,.75fr)]">
          <div className="min-w-0 space-y-5">
            <ScrollReveal>
              <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-2 text-xs font-semibold"><Eye className="h-4 w-4" /> Projector preview</div>
                  <span className="hidden text-[10px] text-slate-400 sm:inline">Live same-origin preview</span>
                </div>
                <iframe
                  title="Live projector preview"
                  src="/projector"
                  className="block aspect-video w-full min-w-0 max-w-full border-0 bg-black"
                  loading="eager"
                />
              </section>
            </ScrollReveal>

            <ScrollReveal>
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-semibold"><Music2 className="h-4 w-4" /> Song presentation</div>
                  {selectedSong && (
                    <button type="button" onClick={clearSong} className="text-[10px] font-semibold text-red-700">Clear song</button>
                  )}
                </div>
                {songs.length === 0 ? (
                  <p className="mt-3 text-xs leading-5 text-slate-400">Create a song in the Songs page to control its slides here.</p>
                ) : (
                  <>
                    <label className="mt-4 block text-xs font-semibold text-slate-600">
                      Select song
                      <select value={selectedSongId} onChange={(event) => chooseSong(event.target.value)} className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal">
                        <option value="">Choose a song</option>
                        {songs.map((song) => <option key={song.id} value={song.id}>{song.title}</option>)}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={toggleSongAutoAdvance}
                      aria-pressed={songAutoAdvance}
                      className={`mt-3 flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                        songAutoAdvance
                          ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                          : "border-slate-200 bg-slate-50 text-slate-600"
                      }`}
                    >
                      <span>
                        <span className="block">Auto-advance from microphone</span>
                        <span className="mt-1 block text-[10px] font-normal opacity-70">
                          {songAutoAdvance ? "Listening for the next lyrics" : "Manual slide control"}
                        </span>
                      </span>
                      <span className={`h-2.5 w-2.5 rounded-full ${songAutoAdvance ? "bg-emerald-500" : "bg-slate-400"}`} />
                    </button>
                    {selectedSong && (
                      <>
                        <button type="button" onClick={projectSong} className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#17352b] text-xs font-semibold text-white">
                          <MonitorUp className="h-4 w-4" /> Show song
                        </button>
                        {songSlides.length > 0 && (
                          <div className="mt-4 rounded-xl bg-[#10251e] p-4 text-white">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#d6bd86]">{songSlides[songSlideIndex]?.sectionLabel}</p>
                            <div className="mt-3 space-y-1">
                              {songSlides[songSlideIndex]?.lines.map((line: string, index: number) => (
                                <p key={`${line}-${index}`} className="text-sm font-semibold leading-6">{line}</p>
                              ))}
                            </div>
                            <div className="mt-4 flex items-center justify-between">
                              <button type="button" onClick={() => sendSongSlide(songSlideIndex - 1)} disabled={songSlideIndex === 0} aria-label="Previous song slide" className="grid h-9 w-9 place-items-center rounded-lg border border-white/20 disabled:opacity-35">
                                <ChevronLeft className="h-4 w-4" />
                              </button>
                              <span className="text-[10px] text-white/60">{songSlideIndex + 1} / {songSlides.length}</span>
                              <button type="button" onClick={() => sendSongSlide(songSlideIndex + 1)} disabled={songSlideIndex >= songSlides.length - 1} aria-label="Next song slide" className="grid h-9 w-9 place-items-center rounded-lg border border-white/20 disabled:opacity-35">
                                <ChevronRight className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        )}
                        {songSections.length > 0 && (
                          <div className="mt-4">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Jump to section</p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {songSections.map((section) => (
                                <button
                                  key={section.id}
                                  type="button"
                                  onClick={() => sendSongSlide(section.slideIndex)}
                                  className={`rounded-lg border px-3 py-2 text-[11px] font-semibold transition ${
                                    songSlides[songSlideIndex]?.sectionId === section.id
                                      ? "border-[#17352b] bg-[#17352b] text-white"
                                      : "border-slate-200 hover:bg-slate-50"
                                  }`}
                                >
                                  {section.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {songSlides.length > 1 && (
                          <div className="mt-4">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Choose a slide</p>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              {songSlides.map((slide, index) => (
                                <button
                                  key={slide.id}
                                  type="button"
                                  onClick={() => sendSongSlide(index)}
                                  className={`min-w-0 w-full rounded-lg border px-3 py-2 text-left transition ${
                                    index === songSlideIndex
                                      ? "border-[#17352b] bg-[#17352b] text-white"
                                      : "border-slate-200 hover:bg-slate-50"
                                  }`}
                                >
                                  <span className="block text-[10px] font-semibold uppercase tracking-[0.12em]">{slide.sectionLabel}</span>
                                  <span className={`mt-1 block min-w-0 truncate text-[10px] ${index === songSlideIndex ? "text-white/70" : "text-slate-500"}`}>
                                    {slide.lines.join(" · ")}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </section>
            </ScrollReveal>

            <ScrollReveal>
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="flex items-center gap-2 text-xs font-semibold"><LayoutGrid className="h-4 w-4" /> Projector controls</div>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(["sermon", "scripture", "both", "original"] as const).map((layout) => (
                    <button key={layout} type="button" onClick={() => sendLayout(layout)} className="h-10 rounded-lg border border-slate-200 text-xs font-semibold capitalize hover:bg-slate-50">{layout}</button>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={clearTranslations} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold">Clear translations</button>
                  <button type="button" onClick={clearScripture} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">Clear scripture</button>
                  <button type="button" onClick={clearMedia} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">Clear media</button>
                </div>
                <label className="mt-4 block text-xs font-semibold text-slate-600">
                  Projector theme
                  <select
                    onChange={(event) => sendTheme(event.target.value as ProjectorThemeId)}
                    value={projectorTheme}
                    className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"
                  >
                    {PROJECTOR_THEMES.map((theme) => <option key={theme.id} value={theme.id}>{theme.name}</option>)}
                  </select>
                </label>
              </section>
            </ScrollReveal>
          </div>

          <div className="min-w-0 space-y-5">
            <ScrollReveal>
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="flex items-center gap-2 text-xs font-semibold"><MonitorUp className="h-4 w-4" /> Scripture review</div>
                {candidates.length === 0 && <p className="mt-3 text-xs text-slate-400">Detected scripture references appear here when the live sermon is running.</p>}
                <div className="mt-3 space-y-3">
                  {candidates.map((candidate) => (
                    <div key={`${candidate.reference.normalized}-${candidate.translation}`} className="rounded-lg border border-slate-200 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold">{candidate.reference.normalized}</p>
                          <p className="mt-1 text-[10px] text-slate-500">{candidate.translation}</p>
                        </div>
                        <button type="button" onClick={() => projectCandidate(candidate)} className="flex h-8 items-center gap-1 rounded-lg bg-[#17352b] px-3 text-[10px] font-semibold text-white">
                          <Check className="h-3.5 w-3.5" /> Approve
                        </button>
                      </div>
                      <p className="mt-2 line-clamp-3 text-xs leading-5 text-slate-600">{candidate.verses[0]?.content}</p>
                    </div>
                  ))}
                </div>
              </section>
            </ScrollReveal>

            <ScrollReveal>
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs font-semibold">Current scripture</div>
                  {currentScripture && <button type="button" onClick={clearScripture} aria-label="Clear current scripture" className="grid h-8 w-8 place-items-center rounded-lg border border-red-200 text-red-700"><Trash2 className="h-3.5 w-3.5" /></button>}
                </div>
                {currentScripture ? (
                  <div className="mt-3">
                    <p className="text-xs font-semibold">{currentScripture.reference.normalized}</p>
                    <p className="mt-2 text-xs leading-5 text-slate-600">{currentScripture.verses[0]?.content}</p>
                  </div>
                ) : <p className="mt-3 text-xs text-slate-400">No scripture is currently projected.</p>}
              </section>
            </ScrollReveal>

            <ScrollReveal>
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="text-xs font-semibold">Live transcript</div>
                {segments.length === 0 && <p className="mt-3 text-xs text-slate-400">Start listening on the Live Sermon page.</p>}
                <div className="mt-3 space-y-3">
                  {segments.slice(0, 6).map((segment) => (
                    <div key={segment.id} className="border-l-2 border-slate-200 pl-3">
                      <p className="text-xs leading-5 text-slate-700">{segment.translated || segment.original}</p>
                      {segment.translationPending && <p className="mt-1 text-[10px] text-slate-400">Translating…</p>}
                    </div>
                  ))}
                </div>
              </section>
            </ScrollReveal>

            <ScrollReveal>
              <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
                <div className="text-xs font-semibold">Media</div>
                {mediaItems.length === 0 && <p className="mt-3 text-xs text-slate-400">No media is available.</p>}
                <div className="mt-3 grid gap-2">
                  {mediaItems.map((item) => (
                    <button key={item.id} type="button" onClick={() => projectMedia(item)} className="flex min-w-0 items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left text-xs hover:bg-slate-50">
                      <span className="min-w-0 flex-1 truncate">{item.filename}</span>
                      <span className="ml-2 shrink-0 text-[10px] uppercase text-slate-400">{item.kind}</span>
                    </button>
                  ))}
                </div>
              </section>
            </ScrollReveal>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
