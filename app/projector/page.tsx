"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  DEFAULT_PROJECTOR_FONT,
  DEFAULT_PROJECTOR_FONT_SIZE,
  DEFAULT_PROJECTOR_FONT_WEIGHT,
  DEFAULT_PROJECTOR_THEME,
  isProjectorFontId,
  isProjectorFontSize,
  isProjectorFontWeight,
  isProjectorTypography,
  isProjectorThemeId,
  PROJECTOR_FONT_SIZE_STORAGE_KEY,
  PROJECTOR_FONT_WEIGHT_STORAGE_KEY,
  PROJECTOR_FONT_STORAGE_KEY,
  PROJECTOR_FONTS,
  PROJECTOR_THEME_STORAGE_KEY,
  PROJECTOR_THEMES,
  type ProjectorFontId,
  type ProjectorFontWeight,
  type ProjectorThemeId,
} from "@/lib/projector-themes";
import { ProjectorThreeBackdrop } from "../components/projector-three-backdrop";

type Scripture = {
  reference: { normalized: string };
  translation?: string;
  verses: Array<{ verse_number: number; content: string }>;
  copyright?: string;
};

function isScripture(value: unknown): value is Scripture {
  if (!value || typeof value !== "object") return false;
  const scripture = value as { reference?: unknown; verses?: unknown };
  if (!scripture.reference || typeof scripture.reference !== "object" || !Array.isArray(scripture.verses)) {
    return false;
  }
  const reference = scripture.reference as { normalized?: unknown };
  return typeof reference.normalized === "string" && scripture.verses.every((verse) => (
    Boolean(verse) &&
    typeof verse === "object" &&
    typeof (verse as { verse_number?: unknown }).verse_number === "number" &&
    typeof (verse as { content?: unknown }).content === "string"
  ));
}

type ProjectedSentence = {
  id: string;
  sessionId: string;
  sequenceNumber: number;
  text: string;
};

type StoredSegment = {
  id: string;
  sessionId: string;
  sequenceNumber: number;
  translated: string;
};

type ProjectedMedia = {
  id: string;
  url: string;
  filename: string;
  contentType: string;
  kind: "image" | "video";
};

function isProjectedMedia(value: unknown): value is ProjectedMedia {
  if (!value || typeof value !== "object") return false;
  const media = value as Partial<ProjectedMedia>;
  return typeof media.id === "string" &&
    typeof media.url === "string" &&
    media.url.startsWith("https://") &&
    typeof media.filename === "string" &&
    typeof media.contentType === "string" &&
    (media.kind === "image" || media.kind === "video");
}

function scaledFontSize(minimumRem: number, preferredVw: number, maximumRem: number, scale: number) {
  return `clamp(${(minimumRem * scale).toFixed(3)}rem, ${(preferredVw * scale).toFixed(3)}vw, ${(maximumRem * scale).toFixed(3)}rem)`;
}

function scaledFixedFontSize(rem: number, scale: number) {
  return `${(rem * scale).toFixed(3)}rem`;
}

function readSavedSentences() {
  const raw = localStorage.getItem("sermonbridge-live-segments");
  if (!raw) return { sessionId: null, sentences: [] as ProjectedSentence[] };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { sessionId: null, sentences: [] as ProjectedSentence[] };
    const segments = parsed.filter((item): item is StoredSegment => {
      if (!item || typeof item !== "object") return false;
      const segment = item as Partial<StoredSegment>;
      return typeof segment.id === "string" &&
        typeof segment.sessionId === "string" &&
        typeof segment.sequenceNumber === "number" &&
        typeof segment.translated === "string";
    });
    const sessionId = segments[segments.length - 1]?.sessionId ?? null;
    const sentences = segments
      .filter((segment) => segment.sessionId === sessionId && segment.translated.trim())
      .map((segment) => ({
        id: segment.id,
        sessionId: segment.sessionId,
        sequenceNumber: segment.sequenceNumber,
        text: segment.translated,
      }))
      .sort((left, right) => left.sequenceNumber - right.sequenceNumber)
      .slice(-80);
    return { sessionId, sentences };
  } catch {
    return { sessionId: null, sentences: [] as ProjectedSentence[] };
  }
}

export default function ProjectorPage() {
  const [scripture, setScripture] = useState<Scripture | null>(null);
  const [sentences, setSentences] = useState<ProjectedSentence[]>([]);
  const [layout, setLayout] = useState("sermon");
  const [themeId, setThemeId] = useState<ProjectorThemeId>(DEFAULT_PROJECTOR_THEME);
  const [projectorFont, setProjectorFont] = useState<ProjectorFontId>(DEFAULT_PROJECTOR_FONT);
  const [projectorFontSize, setProjectorFontSize] = useState(DEFAULT_PROJECTOR_FONT_SIZE);
  const [projectorFontWeight, setProjectorFontWeight] = useState<ProjectorFontWeight>(DEFAULT_PROJECTOR_FONT_WEIGHT);
  const [projectedMedia, setProjectedMedia] = useState<ProjectedMedia | null>(null);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [videoPlaybackBlocked, setVideoPlaybackBlocked] = useState(false);
  const [mediaProjectionError, setMediaProjectionError] = useState("");
  const [isProjectorOutput, setIsProjectorOutput] = useState(false);
  const [isBrowserOutput, setIsBrowserOutput] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState("");
  const feedRef = useRef<HTMLDivElement | null>(null);
  const scriptureRef = useRef<HTMLDivElement | null>(null);
  const scriptureDismissTimerRef = useRef<number | null>(null);
  const projectedScriptureKeyRef = useRef<string | null>(null);
  const isProjectorOutputRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeSessionRef = useRef<string | null>(null);
  const hasAutoScrolledRef = useRef(false);
  const mediaRequestRef = useRef(0);
  const videoRepeatModeRef = useRef<"once" | "continuous">("once");
  const repeatOncePlayedRef = useRef(false);
  const receiveScripture = useCallback((passage: Scripture) => {
    const key = JSON.stringify(passage);
    if (projectedScriptureKeyRef.current === key) return;
    projectedScriptureKeyRef.current = key;
    setScripture(passage);
    setLayout("both");
  }, []);

  useEffect(() => {
    if (projectedMedia?.kind !== "video") return;
    const video = videoRef.current;
    if (!video) return;

    void video.play()
      .then(() => setVideoPlaybackBlocked(false))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "NotAllowedError")) {
          console.error("Could not autoplay projected video with sound.", error);
        }
        setVideoPlaybackBlocked(true);
      });
  }, [projectedMedia]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const isOutput = new URLSearchParams(window.location.search).get("output") === "1";
      isProjectorOutputRef.current = isOutput;
      setIsProjectorOutput(isOutput);
      setIsBrowserOutput(
        isOutput && !isTauri(),
      );
    }, 0);
    const updateFullscreenState = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", updateFullscreenState);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("fullscreenchange", updateFullscreenState);
    };
  }, []);

  async function enterFullscreen() {
    setFullscreenError("");
    if (typeof document.documentElement.requestFullscreen !== "function") {
      setFullscreenError("Fullscreen is not available in this browser. Press F11 to hide the browser bars.");
      return;
    }

    try {
      await document.documentElement.requestFullscreen();
    } catch (error) {
      console.error("Could not enter fullscreen projector mode.", error);
      setFullscreenError("Fullscreen was blocked. Press F11 or click the button again.");
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedScripture = localStorage.getItem("sermonbridge-current-scripture");
      const savedLayout = localStorage.getItem("sermonbridge-projector-layout");
      if (savedScripture) {
        try {
          const parsed: unknown = JSON.parse(savedScripture);
          if (isScripture(parsed)) {
            projectedScriptureKeyRef.current = JSON.stringify(parsed);
            setScripture(parsed);
            setLayout("both");
          } else {
            console.error("Saved projector scripture has an invalid format.");
          }
        } catch (error) {
          console.error("Could not read saved projector scripture.", error);
        }
      } else if (savedLayout) {
        setLayout(savedLayout);
      }
      const savedSentences = readSavedSentences();
      activeSessionRef.current = savedSentences.sessionId;
      if (savedSentences.sentences.length) {
        setSentences(savedSentences.sentences);
      } else {
        const latestTranslation = localStorage.getItem("sermonbridge-projector-translation");
        if (latestTranslation) {
          setSentences([{
            id: "latest-saved-translation",
            sessionId: savedSentences.sessionId ?? "previous-session",
            sequenceNumber: 1,
            text: latestTranslation,
          }]);
        }
      }
      const savedTheme = localStorage.getItem(PROJECTOR_THEME_STORAGE_KEY);
      if (isProjectorThemeId(savedTheme)) setThemeId(savedTheme);
      const savedFont = localStorage.getItem(PROJECTOR_FONT_STORAGE_KEY);
      if (isProjectorFontId(savedFont)) setProjectorFont(savedFont);
      const savedFontSize = Number(localStorage.getItem(PROJECTOR_FONT_SIZE_STORAGE_KEY));
      if (isProjectorFontSize(savedFontSize)) setProjectorFontSize(savedFontSize);
      const savedFontWeight = Number(localStorage.getItem(PROJECTOR_FONT_WEIGHT_STORAGE_KEY));
      if (isProjectorFontWeight(savedFontWeight)) setProjectorFontWeight(savedFontWeight);
    }, 0);

    const channel = new BroadcastChannel("sermonbridge-projector");
    channel.onmessage = (event) => {
      if (event.data?.type === "scripture") {
        if (isScripture(event.data.payload)) {
          receiveScripture(event.data.payload);
        } else {
          console.error("Received projector scripture with an invalid format.");
        }
      }
      if (event.data.type === "scripture-scroll" && !isProjectorOutputRef.current) {
        window.dispatchEvent(new CustomEvent("sermonbridge-projector-scripture-scroll", {
          detail: event.data.payload,
        }));
      }
      if (event.data.type === "scripture-position") {
        window.dispatchEvent(new CustomEvent("sermonbridge-projector-scripture-position", {
          detail: event.data.payload,
        }));
      }
      if (event.data.type === "scripture-position-request" && !isProjectorOutputRef.current) {
        const passage = scriptureRef.current;
        if (passage) {
          const maxScroll = passage.scrollHeight - passage.clientHeight;
          channel.postMessage({
            type: "scripture-position",
            payload: maxScroll > 0 ? passage.scrollTop / maxScroll : 0,
          });
        }
      }
      if (event.data?.type === "session-start" && typeof event.data.payload === "string") {
        activeSessionRef.current = event.data.payload;
        setSentences([]);
        setScripture(null);
        projectedScriptureKeyRef.current = null;
      }
      if (event.data?.type === "session-stop" && event.data.payload === activeSessionRef.current) {
        activeSessionRef.current = null;
        setSentences([]);
        setScripture(null);
        projectedScriptureKeyRef.current = null;
      }
      if (event.data?.type === "clear-translations") setSentences([]);
      if (event.data?.type === "translation" && typeof event.data.payload === "string") {
        const sessionId = typeof event.data.sessionId === "string"
          ? event.data.sessionId
          : activeSessionRef.current ?? "previous-session";
        const sequenceNumber = Number.isFinite(event.data.sequenceNumber)
          ? event.data.sequenceNumber as number
          : Date.now();
        const sentence: ProjectedSentence = {
          id: typeof event.data.segmentId === "string"
            ? event.data.segmentId
            : `${sessionId}-${sequenceNumber}`,
          sessionId,
          sequenceNumber,
          text: event.data.payload,
        };
        if (activeSessionRef.current !== sessionId) {
          activeSessionRef.current = sessionId;
          setSentences([sentence]);
        } else {
          setSentences((current) => [
            ...current.filter((item) => item.id !== sentence.id),
            sentence,
          ].sort((left, right) => left.sequenceNumber - right.sequenceNumber).slice(-80));
        }
      }
      if (event.data?.type === "layout") setLayout(event.data.payload);
      if (event.data?.type === "media" && typeof event.data.payload === "string") {
        const mediaId = event.data.payload;
        const requestId = ++mediaRequestRef.current;
        setMediaProjectionError("");
        void fetch(`/api/media/${encodeURIComponent(mediaId)}/play`, { cache: "no-store" })
          .then(async (response) => {
            const result: unknown = await response.json();
            if (!response.ok) {
              const message = result && typeof result === "object" && "error" in result && typeof result.error === "string"
                ? result.error
                : "Could not load the selected media.";
              throw new Error(message);
            }
            const playback = result && typeof result === "object" ? { ...result, id: mediaId } : null;
            if (!isProjectedMedia(playback)) {
              throw new Error("The media playback response was invalid.");
            }
            if (requestId === mediaRequestRef.current) {
              setIsVideoMuted(false);
              setVideoPlaybackBlocked(false);
              videoRepeatModeRef.current = "once";
              repeatOncePlayedRef.current = false;
              setProjectedMedia(playback);
            }
          })
          .catch((error: unknown) => {
            if (requestId !== mediaRequestRef.current) return;
            console.error("Could not project the selected media.", error);
            setProjectedMedia(null);
            setMediaProjectionError(error instanceof Error ? error.message : "Could not load the selected media.");
          });
      }
      if (event.data?.type === "media-repeat" &&
        (event.data.payload === "once" || event.data.payload === "continuous")) {
        videoRepeatModeRef.current = event.data.payload;
        repeatOncePlayedRef.current = false;
        const video = videoRef.current;
        if (video) video.loop = event.data.payload === "continuous";
      }
      if (event.data?.type === "clear-media") {
        mediaRequestRef.current += 1;
        setProjectedMedia(null);
        setIsVideoMuted(false);
        setVideoPlaybackBlocked(false);
        setMediaProjectionError("");
      }
      if (event.data?.type === "theme" && isProjectorThemeId(event.data.payload)) setThemeId(event.data.payload);
      if (event.data?.type === "typography" && isProjectorTypography(event.data.payload)) {
        setProjectorFont(event.data.payload.fontId);
        setProjectorFontSize(event.data.payload.fontSize);
        setProjectorFontWeight(event.data.payload.fontWeight);
      }
    };
    const projectorSettingsStorageListener = (event: StorageEvent) => {
      if (event.key === PROJECTOR_THEME_STORAGE_KEY && isProjectorThemeId(event.newValue)) {
        setThemeId(event.newValue);
      }
      if (event.key === PROJECTOR_FONT_STORAGE_KEY && isProjectorFontId(event.newValue)) {
        setProjectorFont(event.newValue);
      }
      if (event.key === PROJECTOR_FONT_SIZE_STORAGE_KEY && event.newValue !== null) {
        const fontSize = Number(event.newValue);
        if (isProjectorFontSize(fontSize)) setProjectorFontSize(fontSize);
      }
      if (event.key === PROJECTOR_FONT_WEIGHT_STORAGE_KEY && event.newValue !== null) {
        const fontWeight = Number(event.newValue);
        if (isProjectorFontWeight(fontWeight)) setProjectorFontWeight(fontWeight);
      }
    };
    const scriptureStorageListener = (event: StorageEvent) => {
      if (event.key !== "sermonbridge-current-scripture" || !event.newValue) return;
      try {
        const parsed: unknown = JSON.parse(event.newValue);
        if (isScripture(parsed)) {
          receiveScripture(parsed);
        } else {
          console.error("Stored projector scripture has an invalid format.");
        }
      } catch (error) {
        console.error("Could not read projector scripture from storage.", error);
      }
    };
    const scriptureListener = (event: Event) => {
      const passage: unknown = (event as CustomEvent<unknown>).detail;
      if (isScripture(passage)) {
        receiveScripture(passage);
      } else {
        console.error("Received projector scripture with an invalid format.");
      }
    };
    window.addEventListener("storage", projectorSettingsStorageListener);
    window.addEventListener("storage", scriptureStorageListener);
    window.addEventListener("sermonbridge-scripture", scriptureListener);
    return () => {
      channel.close();
      window.removeEventListener("storage", projectorSettingsStorageListener);
      window.removeEventListener("storage", scriptureStorageListener);
      window.removeEventListener("sermonbridge-scripture", scriptureListener);
      window.clearTimeout(timer);
    };
  }, [receiveScripture]);

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed || sentences.length === 0) return;
    const frame = window.requestAnimationFrame(() => {
      feed.scrollTo({
        top: feed.scrollHeight,
        behavior: hasAutoScrolledRef.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "smooth"
          : "auto",
      });
      hasAutoScrolledRef.current = true;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [sentences]);

  useEffect(() => {
    const passage = scriptureRef.current;
    if (!passage) return;

    if (scriptureDismissTimerRef.current !== null) {
      window.clearTimeout(scriptureDismissTimerRef.current);
      scriptureDismissTimerRef.current = null;
    }
    passage.scrollTop = 0;
    const maxScroll = passage.scrollHeight - passage.clientHeight;
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const wordCount = passage.textContent?.trim().split(/\s+/).filter(Boolean).length ?? 0;
    const durationMs = Math.max(6_000, (wordCount / 100) * 60_000);
    const pixelsPerMs = maxScroll / durationMs;
    let frameId: number | null = null;
    let startTimer: number | null = null;
    let previousFrameTime = 0;
    let targetScrollTop = 0;
    let userScrolled = false;
    const scrollChannel = new BroadcastChannel("sermonbridge-projector");
    const scheduleDismissal = () => {
      if (scriptureDismissTimerRef.current !== null) return;
      scriptureDismissTimerRef.current = window.setTimeout(() => {
        scriptureDismissTimerRef.current = null;
        setScripture(null);
        setLayout("sermon");
        projectedScriptureKeyRef.current = null;
        const savedScripture = localStorage.getItem("sermonbridge-current-scripture");
        if (savedScripture === JSON.stringify(scripture)) {
          localStorage.removeItem("sermonbridge-current-scripture");
        }
      }, 60_000);
    };
    const checkPassageEnd = () => {
      if (passage.scrollTop + passage.clientHeight >= passage.scrollHeight - 2) {
        scheduleDismissal();
      } else if (scriptureDismissTimerRef.current !== null) {
        window.clearTimeout(scriptureDismissTimerRef.current);
        scriptureDismissTimerRef.current = null;
      }
      if (!isProjectorOutput) {
        const currentMaxScroll = passage.scrollHeight - passage.clientHeight;
        const progress = currentMaxScroll > 0 ? passage.scrollTop / currentMaxScroll : 0;
        scrollChannel.postMessage({ type: "scripture-position", payload: progress });
      }
    };

    const stopAutoScroll = () => {
      userScrolled = true;
      if (startTimer !== null) window.clearTimeout(startTimer);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
    const handleRemoteScroll = (event: Event) => {
      const command = (event as CustomEvent<unknown>).detail;
      if (command !== "up" && command !== "down" && command !== "top" && command !== "bottom") return;
      stopAutoScroll();
      const currentMaxScroll = passage.scrollHeight - passage.clientHeight;
      let targetScrollTop = passage.scrollTop;
      if (command === "top") targetScrollTop = 0;
      if (command === "bottom") targetScrollTop = currentMaxScroll;
      if (command === "up") targetScrollTop -= Math.max(100, passage.clientHeight * 0.65);
      if (command === "down") targetScrollTop += Math.max(100, passage.clientHeight * 0.65);
      targetScrollTop = Math.max(0, Math.min(targetScrollTop, currentMaxScroll));

      if (targetScrollTop < currentMaxScroll - 2 && scriptureDismissTimerRef.current !== null) {
        window.clearTimeout(scriptureDismissTimerRef.current);
        scriptureDismissTimerRef.current = null;
      }
      passage.scrollTo({
        top: targetScrollTop,
        behavior: prefersReducedMotion ? "auto" : "smooth",
      });
      if (
        targetScrollTop >= currentMaxScroll - 2 &&
        Math.abs(targetScrollTop - passage.scrollTop) < 2
      ) {
        scheduleDismissal();
      }
    };
    const handleRemotePosition = (event: Event) => {
      if (!isProjectorOutput) return;
      const progress = (event as CustomEvent<unknown>).detail;
      if (typeof progress !== "number" || !Number.isFinite(progress)) return;
      stopAutoScroll();
      const currentMaxScroll = passage.scrollHeight - passage.clientHeight;
      passage.scrollTop = Math.max(0, Math.min(progress, 1)) * currentMaxScroll;
    };

    const advance = (time: number) => {
      if (userScrolled) return;
      const elapsed = previousFrameTime === 0 ? 0 : Math.min(time - previousFrameTime, 100);
      previousFrameTime = time;
      const currentMaxScroll = passage.scrollHeight - passage.clientHeight;
      targetScrollTop = Math.min(targetScrollTop + elapsed * pixelsPerMs, currentMaxScroll);
      passage.scrollTop = targetScrollTop;
      if (passage.scrollTop < currentMaxScroll) {
        frameId = window.requestAnimationFrame(advance);
      } else {
        scheduleDismissal();
      }
    };

    passage.addEventListener("scroll", checkPassageEnd, { passive: true });
    passage.addEventListener("wheel", stopAutoScroll, { passive: true });
    passage.addEventListener("touchstart", stopAutoScroll, { passive: true });
    window.addEventListener("sermonbridge-projector-scripture-scroll", handleRemoteScroll);
    window.addEventListener("sermonbridge-projector-scripture-position", handleRemotePosition);
    if (isProjectorOutput) {
      scrollChannel.postMessage({ type: "scripture-position-request" });
    }
    if (maxScroll <= 0) {
      scheduleDismissal();
    } else if (!prefersReducedMotion) {
      startTimer = window.setTimeout(() => {
        frameId = window.requestAnimationFrame(advance);
      }, 2_000);
    }

    return () => {
      if (scriptureDismissTimerRef.current !== null) {
        window.clearTimeout(scriptureDismissTimerRef.current);
        scriptureDismissTimerRef.current = null;
      }
      if (startTimer !== null) window.clearTimeout(startTimer);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      passage.removeEventListener("scroll", checkPassageEnd);
      passage.removeEventListener("wheel", stopAutoScroll);
      passage.removeEventListener("touchstart", stopAutoScroll);
      window.removeEventListener("sermonbridge-projector-scripture-scroll", handleRemoteScroll);
      window.removeEventListener("sermonbridge-projector-scripture-position", handleRemotePosition);
      scrollChannel?.close();
    };
  }, [scripture, isProjectorOutput]);

  const theme = PROJECTOR_THEMES.find((item) => item.id === themeId) ?? PROJECTOR_THEMES[0];
  const font = PROJECTOR_FONTS.find((item) => item.id === projectorFont) ?? PROJECTOR_FONTS[0];
  const fontScale = projectorFontSize / 100;
  const showTranslation = layout === "sermon" || layout === "both" || layout === "original";
  const showScripture = layout === "scripture" || layout === "both";

  return (
    <main
      className={`relative h-[100dvh] min-h-[100svh] overflow-hidden ${isProjectorOutput && (isFullscreen || !isBrowserOutput) ? "cursor-none" : ""}`}
      style={{
        background: theme.background,
        color: theme.foreground,
        fontFamily: font.fontFamily ?? theme.fontFamily,
      }}
    >
      <ProjectorThreeBackdrop themeId={theme.id} accent={theme.accent} />
      {isBrowserOutput && !isFullscreen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center px-6 text-center"
          style={{ background: theme.background, color: theme.foreground }}
        >
          <div className="max-w-md">
            <p className="text-sm font-semibold uppercase tracking-[0.2em]" style={{ color: theme.accent }}>
              Projector output
            </p>
            <h1 className="mt-4 text-3xl font-semibold">Start fullscreen projection</h1>
            <p className="mt-3 text-sm leading-6" style={{ color: theme.muted }}>
              Enter fullscreen to hide browser controls and fill the projector screen.
            </p>
            <button
              type="button"
              onClick={enterFullscreen}
              className="mt-7 rounded-full bg-white px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-slate-100"
            >
              Enter fullscreen
            </button>
            <p className="mt-4 text-xs" style={{ color: theme.muted }}>
              Press Esc to exit. If fullscreen is blocked, press F11.
            </p>
            {fullscreenError && <p role="alert" className="mt-4 text-sm text-red-300">{fullscreenError}</p>}
          </div>
        </div>
      )}
      {projectedMedia ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black">
          {projectedMedia.kind === "image" ? (
            <Image src={projectedMedia.url} alt={projectedMedia.filename} fill unoptimized sizes="100vw" className="object-contain" />
          ) : (
            <>
              <video
                key={projectedMedia.id}
                ref={videoRef}
                src={projectedMedia.url}
                controls
                muted={isVideoMuted}
                playsInline
                onVolumeChange={(event) => setIsVideoMuted(event.currentTarget.muted)}
                onPlaying={() => setVideoPlaybackBlocked(false)}
                onEnded={() => {
                  const video = videoRef.current;
                  if (!video) return;
                  if (videoRepeatModeRef.current === "once" && !repeatOncePlayedRef.current) {
                    repeatOncePlayedRef.current = true;
                    video.currentTime = 0;
                    void video.play().catch((error: unknown) => {
                      console.error("Could not repeat projected video once.", error);
                      setVideoPlaybackBlocked(true);
                    });
                  }
                }}
                aria-label={projectedMedia.filename}
                className="h-full w-full object-contain"
              />
              <button
                type="button"
                aria-pressed={isVideoMuted}
                onClick={() => setIsVideoMuted((muted) => !muted)}
                className="absolute right-5 top-5 z-30 rounded-lg bg-black/75 px-4 py-2 text-sm font-semibold text-white shadow-lg transition hover:bg-black"
              >
                {isVideoMuted ? "Unmute video" : "Mute video"}
              </button>
              {videoPlaybackBlocked && (
                <button
                  type="button"
                  onClick={() => {
                    const video = videoRef.current;
                    if (!video) return;
                    video.muted = isVideoMuted;
                    void video.play()
                      .then(() => setVideoPlaybackBlocked(false))
                      .catch((error: unknown) => {
                        console.error("Could not start projected video with sound.", error);
                        setVideoPlaybackBlocked(true);
                      });
                  }}
                  className="absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-slate-950 shadow-lg transition hover:bg-slate-100"
                >
                  {isVideoMuted ? "Play video muted" : "Play video with sound"}
                </button>
              )}
            </>
          )}
        </div>
      ) : (
      <div className="relative mx-auto flex h-full min-h-0 w-full max-w-[1600px] flex-col items-center justify-center px-8 py-8 text-center sm:px-[8vw] sm:py-10 lg:px-[11vw]">
        {mediaProjectionError && (
          <p role="alert" className="absolute bottom-4 z-30 rounded-lg bg-black/80 px-4 py-2 text-sm text-white">
            {mediaProjectionError}
          </p>
        )}
        {showTranslation && (
          <section className="w-full">
            <div
              ref={feedRef}
              className="projector-feed mx-auto w-full max-w-[1320px] overflow-y-auto"
              style={{ height: layout === "both" ? "40vh" : "68vh" }}
              aria-live="polite"
              aria-relevant="additions text"
            >
              {sentences.length === 0 ? (
                <div className="flex h-full items-center justify-center">
                  <p
                    className="break-words leading-[1.2] tracking-[-0.025em]"
                    style={{
                      color: theme.muted,
                      fontWeight: projectorFontWeight,
                      fontSize: layout === "original"
                        ? scaledFontSize(2, 5, 5.75, fontScale)
                        : scaledFontSize(1.6, 4, 4.5, fontScale),
                    }}
                  >
                    {layout === "original" ? "Waiting for sermon text" : "Waiting for sermon translation"}
                  </p>
                </div>
              ) : (
                <div className="flex min-h-full flex-col justify-end gap-3 py-4 sm:gap-5 sm:py-6">
                  {sentences.map((sentence) => (
                    <p
                      key={sentence.id}
                      className="projector-line-enter mx-auto w-full break-words border-b pb-3 leading-[1.2] tracking-[-0.025em] last:border-b-0 sm:pb-5"
                      style={{
                        borderColor: theme.line,
                        color: theme.foreground,
                        fontWeight: projectorFontWeight,
                        fontSize: layout === "both"
                          ? scaledFontSize(1.45, 3.2, 3.5, fontScale)
                          : scaledFontSize(1.8, 4.6, 5, fontScale),
                      }}
                    >
                      {sentence.text}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
        {showScripture && (
          <section
            className={`w-full ${layout === "both" ? "mt-3 sm:mt-4" : ""}`}
          >
            {scripture ? (
              <div
                aria-label="Scripture passage"
                className={`relative mx-auto w-full max-w-[1400px] overflow-hidden rounded-2xl border text-left shadow-2xl sm:rounded-3xl ${
                  layout === "both"
                    ? "px-4 py-3 sm:px-7 sm:py-4 lg:px-10 lg:py-5"
                    : "px-5 py-5 sm:px-10 sm:py-8 lg:px-14 lg:py-10"
                }`}
                style={{
                  borderColor: theme.line,
                  background: `color-mix(in srgb, ${theme.background} 88%, ${theme.foreground} 12%)`,
                  boxShadow: `0 24px 80px ${theme.background}66`,
                }}
              >
                <div className={`flex items-center justify-center gap-3 ${layout === "both" ? "mb-2 sm:mb-3" : "mb-4 sm:mb-6"}`}>
                  <span className="h-px w-8 sm:w-16" style={{ background: theme.line }} />
                  <p
                    className="text-[0.58rem] font-semibold uppercase tracking-[0.3em] sm:text-xs"
                    style={{ color: theme.accent }}
                  >
                    Scripture reading
                  </p>
                  <span className="h-px w-8 sm:w-16" style={{ background: theme.line }} />
                </div>
                <div className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center sm:gap-x-4 ${
                  layout === "both" ? "mb-2 sm:mb-3" : "mb-4 sm:mb-6"
                }`}>
                  <h2
                    className="text-[clamp(1.15rem,2.4vw,2.2rem)] font-semibold tracking-[0.01em]"
                    style={{ color: theme.foreground, fontWeight: projectorFontWeight }}
                  >
                    {scripture.reference.normalized}
                  </h2>
                  {scripture.translation && (
                    <span
                      className="rounded-full border px-3 py-1 text-[0.58rem] font-semibold uppercase tracking-[0.16em] sm:px-4 sm:text-xs"
                      style={{
                        borderColor: theme.line,
                        color: theme.accent,
                        background: `${theme.foreground}0a`,
                      }}
                    >
                      {scripture.translation}
                    </span>
                  )}
                </div>
                <div
                  ref={scriptureRef}
                  className={`projector-scripture mx-auto ${layout === "both" ? "max-h-[18vh] sm:max-h-[20vh]" : "max-h-[43vh] sm:max-h-[48vh]"} max-w-[1180px] overflow-y-auto pr-2 text-left`}
                  style={{ color: theme.foreground }}
                  aria-live="polite"
                >
                  <div className={layout === "both" ? "space-y-2 sm:space-y-3" : "space-y-3 sm:space-y-4"}>
                    {scripture.verses.map((verse) => (
                      <p
                        key={verse.verse_number}
                        className="relative break-words pl-[1.8em] leading-[1.45] tracking-[-0.015em] sm:pl-[2.1em]"
                        style={{
                          fontWeight: projectorFontWeight,
                          fontSize: scaledFontSize(1.05, layout === "both" ? 2.15 : 2.6, layout === "both" ? 2.35 : 3.2, fontScale),
                        }}
                      >
                        <span
                          className="absolute left-0 top-[0.22em] w-[1.35em] text-right text-[0.62em] font-semibold tabular-nums"
                          style={{ color: theme.accent }}
                          aria-label={`Verse ${verse.verse_number}`}
                        >
                          {verse.verse_number}
                        </span>
                        {verse.content}
                      </p>
                    ))}
                  </div>
                </div>
                {scripture.copyright && (
                  <p className={`mx-auto max-w-[1100px] text-center text-[clamp(0.55rem,0.8vw,0.8rem)] leading-5 ${
                    layout === "both" ? "mt-2 sm:mt-3" : "mt-4 sm:mt-6"
                  }`} style={{ color: theme.muted }}>
                    {scripture.copyright}
                  </p>
                )}
              </div>
            ) : (
              <p style={{ color: theme.muted, fontWeight: projectorFontWeight, fontSize: scaledFixedFontSize(1.125, fontScale) }}>Waiting for scripture</p>
            )}
          </section>
        )}
      </div>
      )}
    </main>
  );
}
