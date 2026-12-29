"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import {
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  ListMusic,
  MonitorUp,
  Music2,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AppShell } from "../components/app-shell";
import { GoldenTypographyAnimation } from "../components/golden-typography-animation";
import { ScrollReveal } from "../components/scroll-reveal";
import {
  buildSongSlides,
  CURRENT_SONG_STORAGE_KEY,
  parseSongLyrics,
  readStoredSongs,
  SELECTED_SONG_STORAGE_KEY,
  SONG_COMMAND,
  SONG_AUTO_ADVANCE_STORAGE_KEY,
  SONG_SLIDE_COMMAND,
  SONG_STORAGE_KEY,
  writeStoredSongs,
} from "@/lib/song-presentation.mjs";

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

type SectionDraft = {
  id: string;
  type: SongSection["type"];
  label: string;
  lyrics: string;
};

function createId(prefix: string) {
  return `${prefix}-${typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

function emptySection(type: SongSection["type"] = "verse"): SectionDraft {
  return {
    id: createId("section"),
    type,
    label: type === "verse" ? "Verse 1" : type.charAt(0).toUpperCase() + type.slice(1),
    lyrics: "",
  };
}

function toDraft(song: Song): SectionDraft[] {
  return song.sections.map((section) => ({
    ...section,
    lyrics: section.lines.join("\n"),
  }));
}

export default function SongsPage() {
  const [songs, setSongs] = useState<Song[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [songSlideIndex, setSongSlideIndex] = useState(0);
  const [songAutoAdvance, setSongAutoAdvance] = useState(true);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [songKey, setSongKey] = useState("");
  const [sections, setSections] = useState<SectionDraft[]>([emptySection()]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setSongs(readStoredSongs(localStorage) as Song[]);
        setSongAutoAdvance(localStorage.getItem(SONG_AUTO_ADVANCE_STORAGE_KEY) !== "false");
      } catch (loadError) {
        console.error("Could not load the song library.", loadError);
        setError("The saved song library could not be read.");
      }
    }, 0);

    const syncSongs = (event: StorageEvent) => {
      if (event.key !== SONG_STORAGE_KEY) return;
      try {
        setSongs(readStoredSongs(localStorage) as Song[]);
      } catch (loadError) {
        console.error("Could not sync the song library.", loadError);
        setError("The saved song library could not be read.");
      }
    };
    const syncAutoAdvance = (event: StorageEvent) => {
      if (event.key === SONG_AUTO_ADVANCE_STORAGE_KEY) {
        setSongAutoAdvance(event.newValue !== "false");
      }
    };
    window.addEventListener("storage", syncSongs);
    window.addEventListener("storage", syncAutoAdvance);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", syncSongs);
      window.removeEventListener("storage", syncAutoAdvance);
    };
  }, []);

  const previewSong = useMemo<Song | null>(() => {
    const draftSections = sections
      .map((section) => ({
        id: section.id,
        type: section.type,
        label: section.label.trim(),
        lines: parseSongLyrics(section.lyrics),
      }))
      .filter((section) => section.lines.length > 0);
    if (!title.trim() || draftSections.length === 0) return null;
    return {
      id: selectedId || "preview",
      title: title.trim(),
      author: author.trim(),
      key: songKey.trim(),
      sections: draftSections,
      createdAt: 0,
      updatedAt: 0,
    };
  }, [author, selectedId, sections, songKey, title]);

  const previewSlides = useMemo(
    () => previewSong ? buildSongSlides(previewSong) : [],
    [previewSong],
  );
  const visibleSlideIndex = Math.min(songSlideIndex, Math.max(previewSlides.length - 1, 0));
  const visibleSlide = previewSlides[visibleSlideIndex];

  function resetEditor() {
    setSelectedId("");
    setSongSlideIndex(0);
    setTitle("");
    setAuthor("");
    setSongKey("");
    setSections([emptySection()]);
    setNotice("");
    setError("");
  }

  function editSong(song: Song) {
    setSelectedId(song.id);
    setSongSlideIndex(0);
    setTitle(song.title);
    setAuthor(song.author);
    setSongKey(song.key);
    setSections(toDraft(song));
    setNotice("");
    setError("");
  }

  function updateSection(id: string, patch: Partial<SectionDraft>) {
    setSections((current) => current.map((section) =>
      section.id === id ? { ...section, ...patch } : section,
    ));
  }

  function addSection(type: SongSection["type"]) {
    setSections((current) => [...current, emptySection(type)]);
  }

  function removeSection(id: string) {
    setSections((current) => current.length === 1
      ? current
      : current.filter((section) => section.id !== id));
  }

  function saveSong(): Song | null {
    setError("");
    setNotice("");
    const nextSections = sections
      .map((section) => ({
        id: section.id,
        type: section.type,
        label: section.label.trim() || section.type,
        lines: parseSongLyrics(section.lyrics),
      }))
      .filter((section) => section.lines.length > 0);

    if (!title.trim()) {
      setError("Add a song title before saving.");
      return null;
    }
    if (nextSections.length === 0) {
      setError("Add lyrics to at least one section.");
      return null;
    }

    const now = Date.now();
    const existing = songs.find((song) => song.id === selectedId);
    const song: Song = {
      id: selectedId || createId("song"),
      title: title.trim(),
      author: author.trim(),
      key: songKey.trim(),
      sections: nextSections,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    const nextSongs = [song, ...songs.filter((item) => item.id !== song.id)];
    try {
      writeStoredSongs(localStorage, nextSongs);
      setSongs(nextSongs);
      setSelectedId(song.id);
      setSongSlideIndex(0);
      setNotice(`${song.title} saved.`);
      return song;
    } catch (saveError) {
      console.error("Could not save the song.", saveError);
      setError("The song could not be saved in this browser.");
      return null;
    }
  }

  function saveAndProjectSong() {
    const song = saveSong();
    if (song) projectSong(song);
  }

  function deleteSong(song: Song) {
    if (!window.confirm(`Delete ${song.title}?`)) return;
    const nextSongs = songs.filter((item) => item.id !== song.id);
    try {
      writeStoredSongs(localStorage, nextSongs);
      setSongs(nextSongs);
      if (selectedId === song.id) resetEditor();
      setNotice(`${song.title} deleted.`);
    } catch (deleteError) {
      console.error("Could not delete the song.", deleteError);
      setError("The song could not be deleted.");
    }
  }

  function projectSong(song: Song) {
    try {
      localStorage.setItem(CURRENT_SONG_STORAGE_KEY, JSON.stringify(song));
      localStorage.setItem(SELECTED_SONG_STORAGE_KEY, song.id);
      setSongSlideIndex(0);
      const channel = new BroadcastChannel("sermonbridge-projector");
      channel.postMessage({
        type: SONG_COMMAND,
        payload: { song, slideIndex: 0 },
      });
      channel.close();
      setNotice(`${song.title} sent to the projector.`);
    } catch (projectError) {
      console.error("Could not project the song.", projectError);
      setError("The song could not be sent to the projector.");
    }
  }

  function toggleSongAutoAdvance() {
    const next = !songAutoAdvance;
    try {
      localStorage.setItem(SONG_AUTO_ADVANCE_STORAGE_KEY, String(next));
      setSongAutoAdvance(next);
    } catch (error) {
      console.error("Could not save the song auto-advance setting.", error);
      setError("The song auto-advance setting could not be saved.");
    }
  }

  function sendSongSlide(index: number) {
    if (!selectedId || !previewSong || index < 0 || index >= previewSlides.length) return;
    try {
      localStorage.setItem(CURRENT_SONG_STORAGE_KEY, JSON.stringify(previewSong));
      localStorage.setItem(SELECTED_SONG_STORAGE_KEY, previewSong.id);
      const channel = new BroadcastChannel("sermonbridge-projector");
      channel.postMessage({
        type: SONG_SLIDE_COMMAND,
        payload: { song: previewSong, slideIndex: index },
      });
      channel.close();
      setSongSlideIndex(index);
      setNotice(`${previewSong.title} · Slide ${index + 1} of ${previewSlides.length} sent to the projector.`);
    } catch (projectError) {
      console.error("Could not change the projected song slide.", projectError);
      setError("The song slide could not be sent to the projector.");
    }
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1500px] space-y-6">
        <ScrollReveal>
          <section className="relative min-h-[300px] overflow-hidden rounded-2xl bg-[#01897d] text-white shadow-xl sm:min-h-[340px]">
            <Image
              src="/song-music-hero.jpg"
              alt="Musician playing a guitar"
              fill
              unoptimized
              sizes="(max-width: 1500px) 100vw, 1500px"
              className="object-cover object-center"
              priority
            />
            <GoldenTypographyAnimation symbol="♫" />
            <div className="relative z-30 flex min-h-[300px] flex-col justify-end gap-7 px-5 py-8 sm:min-h-[340px] sm:px-8 sm:py-10 xl:flex-row xl:items-end xl:justify-between xl:gap-10 xl:px-10 xl:py-9">
              <div className="max-w-3xl">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#f0d99e] [text-shadow:0_1px_4px_rgba(0,0,0,0.9)]">Worship presentation</p>
                <h1 className="mt-3 text-3xl font-semibold [text-shadow:0_2px_5px_rgba(0,0,0,0.75)] sm:text-5xl xl:text-6xl">Song Lyrics Studio</h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.9)] sm:text-base sm:leading-7">
                  Create, organize, preview, and present choir lyrics so every verse and chorus is easy for the congregation to follow.
                </p>
              </div>
              <button type="button" onClick={resetEditor} className="flex h-12 w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-white/40 bg-black/25 px-5 text-sm font-semibold text-white transition hover:bg-black/40 sm:w-auto sm:self-start xl:self-auto">
                <Plus className="h-4 w-4" /> Create a song
              </button>
            </div>
          </section>
        </ScrollReveal>

        {(notice || error) && (
          <p role={error ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-sm ${error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
            {error || notice}
          </p>
        )}

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_360px] 2xl:gap-6">
          <ScrollReveal className="min-w-0 xl:col-start-2 xl:row-start-1">
            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">Song library</h2>
                  <p className="mt-1 text-xs text-slate-500">{songs.length} saved songs</p>
                </div>
                <ListMusic className="h-5 w-5 text-[#01897d]" />
              </div>
              <div className="mt-4 space-y-2 xl:max-h-[300px] xl:overflow-y-auto xl:pr-1">
                {songs.length === 0 && (
                  <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-xs leading-5 text-slate-500">
                    Your saved songs will appear here.
                  </p>
                )}
                {songs.map((song) => (
                  <button
                    key={song.id}
                    type="button"
                    onClick={() => editSong(song)}
                    className={`w-full rounded-xl border p-3 text-left transition ${selectedId === song.id ? "border-[#01897d] bg-[#01897d] text-white" : "border-slate-200 hover:border-[#01897d]/40 hover:bg-slate-50"}`}
                  >
                    <span className="block truncate text-sm font-semibold">{song.title}</span>
                    <span className={`mt-1 block truncate text-[11px] ${selectedId === song.id ? "text-white/65" : "text-slate-500"}`}>
                      {song.author || "Unknown author"} · {song.sections.length} sections
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </ScrollReveal>

          <ScrollReveal className="min-w-0 xl:col-start-1 xl:row-span-2 xl:row-start-1 xl:self-start">
            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
              <div className="flex items-center gap-3">
                <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#01897d] text-white">
                  <Music2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">{selectedId ? "Edit song" : "Create a song"}</h2>
                  <p className="mt-1 text-xs text-slate-500">Paste lyrics into each section, then save.</p>
                </div>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px_110px]">
                <label className="text-xs font-semibold text-slate-600">
                  Song title
                  <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Amazing Grace" className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Author
                  <input value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="Artist or writer" className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal" />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  Key
                  <input value={songKey} onChange={(event) => setSongKey(event.target.value)} placeholder="C" className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm font-normal" />
                </label>
              </div>

              <div className="mt-6 space-y-4">
                {sections.map((section, index) => (
                  <div key={section.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 sm:p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                      <label className="w-full shrink-0 text-xs font-semibold text-slate-600 sm:w-[145px]">
                        Section
                        <select value={section.type} onChange={(event) => updateSection(section.id, { type: event.target.value as SectionDraft["type"] })} className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal capitalize">
                          <option value="verse">Verse</option>
                          <option value="chorus">Chorus</option>
                          <option value="prechorus">Pre-chorus</option>
                          <option value="bridge">Bridge</option>
                          <option value="outro">Outro</option>
                        </select>
                      </label>
                      <label className="flex-1 text-xs font-semibold text-slate-600">
                        Label
                        <input value={section.label} onChange={(event) => updateSection(section.id, { label: event.target.value })} className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal" />
                      </label>
                      <button type="button" onClick={() => removeSection(section.id)} disabled={sections.length === 1} aria-label={`Remove section ${index + 1}`} className="grid h-10 w-10 place-items-center rounded-lg border border-red-200 text-red-700 disabled:opacity-40">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <label className="mt-3 block text-xs font-semibold text-slate-600">
                      Lyrics
                      <textarea value={section.lyrics} onChange={(event) => updateSection(section.id, { lyrics: event.target.value })} rows={6} placeholder="Paste each lyric line on a new line..." className="mt-2 w-full resize-y rounded-xl border border-slate-200 px-3 py-3 text-sm leading-6" />
                    </label>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {(["verse", "chorus", "prechorus", "bridge", "outro"] as const).map((type) => (
                  <button key={type} type="button" onClick={() => addSection(type)} className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-semibold capitalize hover:bg-slate-50">
                    + {type}
                  </button>
                ))}
              </div>

              <div className="mt-6 grid gap-2 sm:grid-cols-2">
                <button type="button" onClick={saveSong} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 text-xs font-semibold transition hover:bg-slate-50">
                  <Save className="h-4 w-4" /> Save song
                </button>
                <button type="button" onClick={saveAndProjectSong} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#01897d] text-xs font-semibold text-white transition hover:brightness-110">
                  <MonitorUp className="h-4 w-4" /> Save &amp; project
                </button>
              </div>
            </section>
          </ScrollReveal>

          <ScrollReveal className="min-w-0 xl:col-start-2 xl:row-start-2">
            <section className="min-w-0 space-y-4">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-[#01897d] text-white shadow-xl">
                <div className="relative px-5 py-6">
                  <div className="relative">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#d6bd86]">Projector preview</p>
                    <h2 className="mt-2 text-xl font-semibold">{previewSong?.title || "Untitled song"}</h2>
                    <p className="mt-1 text-xs text-white/60">{previewSong?.author || "Add an author"}{previewSong?.key ? ` · Key ${previewSong.key}` : ""}</p>
                  </div>
                </div>
                <div className="min-h-[270px] bg-[#01897d] px-4 py-8 text-center sm:px-5">
                  {visibleSlide ? (
                    <>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.26em] text-[#d6bd86]">{visibleSlide.sectionLabel}</p>
                      <div className="mt-5 space-y-2">
                        {visibleSlide.lines.map((line: string, index: number) => (
                          <p key={`${line}-${index}`} className="break-words text-base font-semibold leading-7 text-white sm:text-lg sm:leading-8">{line}</p>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="flex min-h-[200px] items-center justify-center">
                      <p className="text-sm text-white/45">Add lyrics to see a live preview.</p>
                    </div>
                  )}
                  {selectedId && previewSlides.length > 0 && (
                    <div className="mt-6 flex items-center justify-center gap-5">
                      <button
                        type="button"
                        onClick={() => sendSongSlide(visibleSlideIndex - 1)}
                        disabled={visibleSlideIndex === 0}
                        aria-label="Previous song slide"
                        className="grid h-9 w-9 place-items-center rounded-lg border border-white/30 disabled:opacity-40"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="text-xs text-white/70">Slide {visibleSlideIndex + 1} of {previewSlides.length}</span>
                      <button
                        type="button"
                        onClick={() => sendSongSlide(visibleSlideIndex + 1)}
                        disabled={visibleSlideIndex >= previewSlides.length - 1}
                        aria-label="Next song slide"
                        className="grid h-9 w-9 place-items-center rounded-lg border border-white/30 disabled:opacity-40"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {selectedId && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Sparkles className="h-4 w-4 text-[#9a7840]" /> Presentation actions
                  </div>
                  <button
                    type="button"
                    onClick={toggleSongAutoAdvance}
                    aria-pressed={songAutoAdvance}
                    className={`mt-4 flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                      songAutoAdvance
                        ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                        : "border-slate-200 bg-slate-50 text-slate-600"
                    }`}
                  >
                    <span>
                      <span className="block">Auto-advance from microphone</span>
                      <span className="mt-1 block text-[10px] font-normal opacity-70">
                        {songAutoAdvance ? "Listening for lyrics on any slide" : "Manual slide control"}
                      </span>
                    </span>
                    <span className={`h-2.5 w-2.5 rounded-full ${songAutoAdvance ? "bg-emerald-500" : "bg-slate-400"}`} />
                  </button>
                  <button type="button" onClick={() => {
                    if (previewSong) projectSong(previewSong);
                  }} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#01897d] text-xs font-semibold text-white">
                    <MonitorUp className="h-4 w-4" /> Project current lyrics
                  </button>
                  <button type="button" onClick={() => {
                    const song = songs.find((item) => item.id === selectedId);
                    if (song) deleteSong(song);
                  }} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-red-200 text-xs font-semibold text-red-700">
                    <Trash2 className="h-4 w-4" /> Delete song
                  </button>
                </div>
              )}

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <BookOpenText className="h-4 w-4 text-[#01897d]" /> Slide plan
                </div>
                <p className="mt-2 text-xs leading-5 text-slate-500">
                  Lyrics are grouped into attractive four-line slides. Use the controls above to preview and advance projected slides.
                </p>
                <div className="mt-3 space-y-2 xl:max-h-[220px] xl:overflow-y-auto xl:pr-1">
                  {previewSlides.slice(0, 5).map((slide, index) => (
                    <div key={slide.id} className="flex items-center gap-3 rounded-lg bg-slate-50 px-3 py-2">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-[10px] font-semibold text-slate-500">{index + 1}</span>
                      <span className="truncate text-[11px] font-semibold">{slide.sectionLabel}</span>
                      <ChevronRight className="ml-auto h-3.5 w-3.5 text-slate-400" />
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </ScrollReveal>
        </div>
      </div>
    </AppShell>
  );
}
