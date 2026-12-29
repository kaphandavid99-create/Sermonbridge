"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  mergeTranscriptChunks,
  normalizeTranscriptForDuplicate,
  removeTranscriptOverlap,
} from "@/lib/transcript-overlap.mjs";
import { SONG_SPEECH_COMMAND } from "@/lib/song-presentation.mjs";
import {
  Languages, MonitorUp, Pause, Play, RotateCcw, Square, Volume2,
} from "lucide-react";
import { AppShell } from "../components/app-shell";
import { ScrollReveal } from "../components/scroll-reveal";

type SpeechRecognitionEventLike = Event & {
  resultIndex?: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
};
type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: Event & { error?: string }) => void) | null;
  onend: (() => void) | null;
};
type RecognitionConstructor = new () => SpeechRecognitionLike;

const LIVE_SETTINGS_CHANGED_EVENT = "sermonbridge-live-settings-changed";
const FINAL_TRANSCRIPT_MERGE_DELAY_MS = 500;

function subscribeToLiveSettings(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === "setting-live-source-language" ||
      event.key === "setting-default-language"
    ) {
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(LIVE_SETTINGS_CHANGED_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(LIVE_SETTINGS_CHANGED_EVENT, callback);
  };
}

function getSavedSourceMode(): string {
  try {
    const saved = localStorage.getItem("setting-live-source-language");
    return saved === "en" || saved === "fr" ? saved : "auto";
  } catch {
    return "auto";
  }
}

function getSavedTargetMode(): string {
  try {
    const savedDefault = localStorage.getItem("setting-default-language");
    if (savedDefault === "French") return "fr";
    if (savedDefault === "English") return "en";
  } catch {
    return "opposite";
  }

  return "opposite";
}

type Segment = {
  id: string;
  sessionId: string;
  sequenceNumber: number;
  originalLanguage: "en" | "fr";
  original: string;
  translated: string;
  translationPending: boolean;
  direction: string;
  time: string;
};

type ScriptureCandidate = {
  reference: {
    book: string;
    chapter: number;
    startVerse: number | null;
    endVerse: number | null;
    normalized: string;
    confidence: number;
  };
  translation: string;
  source?: string;
  lookupVersion?: string;
  copyright?: string;
  verses: Array<{ verse_number: number; content: string }>;
  confidence?: number;
};

type SpokenBibleVersion = "NIV" | "NKJV" | "AMP";

function detectSpokenBibleVersion(text: string): SpokenBibleVersion | null {
  const normalized = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (/\bnew international version\b|\bniv\b|\bn\s+i\s+v\b/.test(normalized)) return "NIV";
  if (/\bnew king james(?: version)?\b|\bnkjv\b|\bn\s+k\s+j\s+v\b/.test(normalized)) return "NKJV";
  if (/\b(?:the )?amplified(?: bible| version)?\b|\bamp\b|\ba\s+m\s+p\b|\bbible amplifiee\b|\bversion amplifiee\b/.test(normalized)) return "AMP";
  return null;
}

function isOnlySpokenBibleVersion(text: string) {
  const withoutVersion = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\bnew international version\b|\bnew king james(?: version)?\b|\bn\s+i\s+v\b|\bn\s+k\s+j\s+v\b|\bamplified(?: bible| version)?\b|\b(?:niv|nkjv|amp)\b/g, " ")
    .replace(/\b(?:the|in|from|of|version|bible|translation|please|read|reading|using|use)\b/g, " ");
  const meaningfulWords = withoutVersion.match(/[a-z0-9]+/g) ?? [];
  return meaningfulWords.length < 3;
}

function findLaptopMicrophone(devices: MediaDeviceInfo[]) {
  return devices.find((device) =>
    device.deviceId !== "default" &&
    /built[\s-]?in|internal|laptop|microphone array|mic array/i.test(device.label),
  );
}

function inferTranscriptLanguage(text: string): "en" | "fr" {
  const frenchWords = new Set([
    "bonjour", "merci", "oui", "non", "je", "nous", "vous", "mais", "avec", "pour",
    "dans", "sur", "qui", "que", "quoi", "est", "sont", "une", "des", "les", "mon",
    "votre", "cette", "comme", "comment", "pourquoi", "parce", "alors", "donc",
    "jamais", "toujours", "aussi", "etre", "avoir", "freres", "soeurs", "aujourd",
  ]);
  const englishWords = new Set([
    "hello", "thanks", "thank", "yes", "no", "we", "you", "they", "but", "with", "for",
    "who", "what", "is", "are", "was", "were", "the", "and", "of", "to", "from",
    "this", "that", "because", "today", "why", "how", "then", "always",
  ]);
  const tokens = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z]+/g) ?? [];
  const frenchScore = tokens.reduce((score, token) => score + Number(frenchWords.has(token)), 0);
  const englishScore = tokens.reduce((score, token) => score + Number(englishWords.has(token)), 0);
  if (/\b(dans|avec|pour|vous|nous|bonjour|merci|aujourd'hui|eglise|seigneur|jesus)\b/i.test(text)) return "fr";
  if (/\b(the|and|you|we|thank|hello|today|church|lord|jesus|god)\b/i.test(text)) return "en";
  if (frenchScore !== englishScore) return frenchScore > englishScore ? "fr" : "en";
  return /[àâäéèêëîïôöùûüÿçœ]/i.test(text) ? "fr" : "en";
}

function mediaRecorderMimeType(types: string[]) {
  if (typeof MediaRecorder === "undefined") return null;
  return types
    .find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

function webmAudioMimeType() {
  return mediaRecorderMimeType(["audio/webm;codecs=opus", "audio/webm"]);
}

function deepgramAudioMimeType() {
  return mediaRecorderMimeType([
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
  ]);
}

export default function LivePage() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [level, setLevel] = useState(0);
  const [listening, setListening] = useState(false);
  const sourceMode = useSyncExternalStore(subscribeToLiveSettings, getSavedSourceMode, () => "auto");
  const savedTargetMode = useSyncExternalStore(subscribeToLiveSettings, getSavedTargetMode, () => "opposite");
  const [targetModeOverride, setTargetModeOverride] = useState<string | null>(null);
  const targetMode = targetModeOverride ?? savedTargetMode;
  const [partial, setPartial] = useState("");
  const [segments, setSegments] = useState<Segment[]>([]);
  const [scriptureCandidates, setScriptureCandidates] = useState<ScriptureCandidate[]>([]);
  const [detectedLanguage, setDetectedLanguage] = useState("Waiting");
  const [status, setStatus] = useState("Microphone stopped");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [r2Configured, setR2Configured] = useState<boolean | null>(null);
  const [r2ConfigurationMessage, setR2ConfigurationMessage] = useState("Checking audio recording availability...");
  const [saveAudioToR2, setSaveAudioToR2] = useState(false);
  const [audioUploadMessage, setAudioUploadMessage] = useState("");
  const [audioUploadPending, setAudioUploadPending] = useState(false);
  const [hasPendingAudioRecording, setHasPendingAudioRecording] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const userSelectedMicrophoneRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const deepgramSocketRef = useRef<WebSocket | null>(null);
  const deepgramRecorderRef = useRef<MediaRecorder | null>(null);
  const r2AudioRecorderRef = useRef<MediaRecorder | null>(null);
  const r2AudioChunksRef = useRef<Blob[]>([]);
  const pendingAudioRecordingRef = useRef<{ sessionId: string; contentType: string; blob: Blob } | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const sequenceRef = useRef(0);
  const shouldListenRef = useRef(false);
  const pendingSegmentWritesRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSegmentSavesRef = useRef<Promise<void>>(Promise.resolve());
  const pendingTranslationsRef = useRef<Promise<void>>(Promise.resolve());
  const recentTranscriptsRef = useRef<Array<{ sessionId: string; text: string }>>([]);
  const segmentContextRef = useRef<Array<{ language: "en" | "fr"; text: string }>>([]);
  const pendingFinalTranscriptRef = useRef<{ text: string; language?: string; timer: number } | null>(null);
  const interimFallbackRef = useRef<{ text: string; language?: string; timer: number } | null>(null);
  const lastFallbackTextRef = useRef("");
  const reconnectTimerRef = useRef<number | null>(null);
  const analyserFrameRef = useRef<number | null>(null);
  const projectedTranslationSequenceRef = useRef(0);
  const projectorSessionRef = useRef<string | null>(null);
  const scriptureDetectionTimerRef = useRef<number | null>(null);
  const scriptureTranscriptResetTimerRef = useRef<number | null>(null);
  const scriptureDetectionSequenceRef = useRef(0);
  const scriptureTranscriptRef = useRef({ text: "" });
  const spokenBibleVersionRef = useRef<SpokenBibleVersion | null>(null);
  const bibleTranslationsRef = useRef<Array<{ abbreviation: string; value: string; source?: string }>>([]);

  useEffect(() => {
    let active = true;
    const mediaDevices = navigator.mediaDevices;
    void fetch("/api/storage/status")
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not check audio recording availability.");
        return response.json() as Promise<{ configured?: unknown; reachable?: unknown }>;
      })
      .then((result) => {
        if (!active) return;
        const reachable = result.configured === true && result.reachable === true;
        setR2Configured(reachable);
        setR2ConfigurationMessage(
          result.configured !== true
            ? "Audio recording storage is not configured. Please contact your administrator."
            : reachable
            ? "Audio recording storage is available."
              : "Audio recording storage is temporarily unavailable. Check your internet connection and try again.",
        );
      })
      .catch(() => {
        if (!active) return;
        setR2Configured(false);
        setR2ConfigurationMessage("Could not verify audio recording storage. Check your internet connection and try again.");
      });
    const refreshDevices = async () => {
      try {
        const items = await mediaDevices?.enumerateDevices();
        if (active && items) {
          const inputs = items.filter((item) => item.kind === "audioinput");
          setDevices(inputs);
          if (!userSelectedMicrophoneRef.current) {
            const savedId = localStorage.getItem("setting-microphone-device-id");
            const savedDevice = inputs.find((item) => item.deviceId === savedId);
            setDeviceId(savedDevice?.deviceId ?? findLaptopMicrophone(inputs)?.deviceId ?? "");
          }
        }
      } catch {
        if (active) setStatus("Unable to list microphones. You can still try the default input.");
      }
    };
    void refreshDevices();
    mediaDevices?.addEventListener("devicechange", refreshDevices);

    return () => {
      active = false;
      mediaDevices?.removeEventListener("devicechange", refreshDevices);
      if (scriptureDetectionTimerRef.current !== null) {
        window.clearTimeout(scriptureDetectionTimerRef.current);
      }
      if (scriptureTranscriptResetTimerRef.current !== null) {
        window.clearTimeout(scriptureTranscriptResetTimerRef.current);
      }
      if (interimFallbackRef.current) {
        window.clearTimeout(interimFallbackRef.current.timer);
        interimFallbackRef.current = null;
      }
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (analyserFrameRef.current) cancelAnimationFrame(analyserFrameRef.current);
      if (pendingFinalTranscriptRef.current) {
        window.clearTimeout(pendingFinalTranscriptRef.current.timer);
        pendingFinalTranscriptRef.current = null;
      }
      if (deepgramRecorderRef.current?.state !== "inactive") deepgramRecorderRef.current?.stop();
      if (r2AudioRecorderRef.current?.state !== "inactive") r2AudioRecorderRef.current?.stop();
      if (deepgramSocketRef.current?.readyState === WebSocket.OPEN) {
        deepgramSocketRef.current.send(JSON.stringify({ type: "CloseStream" }));
      }
      deepgramSocketRef.current?.close();
      if (audioContextRef.current && audioContextRef.current.state !== "closed") {
        void audioContextRef.current.close();
      }
    };
  }, []);

  function startR2AudioRecording(sourceStream: MediaStream, mimeType: string) {
    const recorder = new MediaRecorder(sourceStream, { mimeType });
    r2AudioChunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) r2AudioChunksRef.current.push(event.data);
    };
    recorder.onerror = () => setAudioUploadMessage("Audio recording stopped unexpectedly. Please check the recording status and try again.");
    recorder.start(1000);
    r2AudioRecorderRef.current = recorder;
    setAudioUploadMessage("Recording audio. It will be saved after you stop the service.");
  }

  function stopR2AudioRecording() {
    const recorder = r2AudioRecorderRef.current;
    if (!recorder) return Promise.resolve(new Blob());

    return new Promise<Blob>((resolve, reject) => {
      const finish = () => {
        const blob = new Blob(r2AudioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        r2AudioChunksRef.current = [];
        r2AudioRecorderRef.current = null;
        if (blob.size === 0) {
          reject(new Error("The audio recording is empty."));
        } else {
          resolve(blob);
        }
      };

      if (recorder.state === "inactive") {
        finish();
        return;
      }

      recorder.addEventListener("stop", finish, { once: true });
      try {
        recorder.stop();
      } catch (error) {
        recorder.removeEventListener("stop", finish);
        reject(error);
      }
    });
  }

  async function uploadPendingAudioRecording() {
    const pending = pendingAudioRecordingRef.current;
    if (!pending) return false;
    setAudioUploadPending(true);
    setAudioUploadMessage("Saving sermon audio...");

    try {
      let response: Response;
      try {
        response = await fetch(`/api/sessions/recording?id=${encodeURIComponent(pending.sessionId)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contentType: pending.contentType, byteSize: pending.blob.size }),
        });
      } catch {
        throw new Error("Unable to connect. Make sure Sermon Bridge is online and try again.");
      }
      const result = await response.json() as { uploadUrl?: unknown };
      if (!response.ok || typeof result.uploadUrl !== "string") {
        throw new Error("We couldn't prepare the audio recording upload. Please try again.");
      }

      let uploadResponse: Response;
      try {
        uploadResponse = await fetch(result.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": pending.contentType },
          body: pending.blob,
        });
      } catch {
        throw new Error("We couldn't upload the audio recording. Please check your connection and try again.");
      }
      if (!uploadResponse.ok) {
        await uploadResponse.text();
        throw new Error("We couldn't upload the audio recording. Please try again.");
      }

      let verificationResponse: Response;
      try {
        verificationResponse = await fetch(`/api/sessions/recording?id=${encodeURIComponent(pending.sessionId)}`, {
          method: "HEAD",
        });
      } catch {
        throw new Error("We couldn't verify the audio recording. Please try again.");
      }
      if (verificationResponse.status !== 204) {
        throw new Error("We couldn't confirm that the audio recording was saved. Please try again.");
      }

      pendingAudioRecordingRef.current = null;
      setHasPendingAudioRecording(false);
      setAudioUploadMessage("Audio recording saved. You can download it from History.");
      return true;
    } catch {
      setAudioUploadMessage("We couldn't save the audio recording. Please try again.");
      return false;
    } finally {
      setAudioUploadPending(false);
    }
  }

  async function connectMicrophone() {
    if (!window.isSecureContext) {
      setStatus("Microphone access requires a secure browser connection.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("Your device does not support microphone access.");
      return;
    }

    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId
          ? {
              deviceId: { exact: deviceId },
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
              sampleRate: { ideal: 48000 },
            }
          : {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
              sampleRate: { ideal: 48000 },
            },
      });
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (analyserFrameRef.current) cancelAnimationFrame(analyserFrameRef.current);
      if (audioContextRef.current && audioContextRef.current.state !== "closed") {
        void audioContextRef.current.close();
      }
      streamRef.current = nextStream;
      setStream(nextStream);
      setStatus("Microphone connected");
      try {
        const context = new AudioContext();
        audioContextRef.current = context;
        await context.resume();
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        context.createMediaStreamSource(nextStream).connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const update = () => {
          analyser.getByteFrequencyData(data);
          setLevel(Math.round(data.reduce((sum, value) => sum + value, 0) / data.length));
          analyserFrameRef.current = requestAnimationFrame(update);
        };
        update();
      } catch {
        setStatus("Microphone connected; the audio level meter is unavailable.");
      }
      try {
        const items = await navigator.mediaDevices.enumerateDevices();
        const inputs = items.filter((item) => item.kind === "audioinput");
        setDevices(inputs);
        if (!userSelectedMicrophoneRef.current) {
          const savedId = localStorage.getItem("setting-microphone-device-id");
          const savedDevice = inputs.find((item) => item.deviceId === savedId);
          setDeviceId(savedDevice?.deviceId ?? findLaptopMicrophone(inputs)?.deviceId ?? "");
        }
      } catch {
        setStatus("Microphone connected; microphone names could not be loaded.");
      }
    } catch (error) {
      const errorName = error instanceof DOMException ? error.name : "";
      const message = errorName === "NotAllowedError"
        ? "Microphone access was blocked. Allow it in your browser's site permissions, then try again."
        : errorName === "NotFoundError"
          ? "No microphone was found. Check the laptop's built-in microphone or connect a headset."
          : errorName === "NotReadableError"
            ? "The microphone is busy or disabled. Close other apps using it and check your system input settings."
            : errorName === "OverconstrainedError"
              ? "The selected microphone is unavailable. Choose the laptop default microphone and try again."
              : errorName === "SecurityError"
                ? "Microphone access is blocked for this page. Open Sermon Bridge securely and allow access."
                : "Could not open the microphone. Check browser permission and the selected audio input.";
      setStatus(message);
    }
  }

  async function startListening() {
    let activeStream = streamRef.current;
    if (!activeStream) {
      setStatus("Connecting microphone...");
      await connectMicrophone();
      activeStream = streamRef.current;
      if (!activeStream) return;
    }
    const recordingMimeType = saveAudioToR2 ? webmAudioMimeType() : null;
    if (saveAudioToR2 && r2Configured !== true) {
      setStatus(r2ConfigurationMessage);
      return;
    }
    if (saveAudioToR2 && !recordingMimeType) {
      setStatus("This browser cannot save the selected audio recording.");
      return;
    }
    const speechProvider = localStorage.getItem("setting-speech-provider") ?? "deepgram";
    const browserWindow = window as Window & {
      webkitSpeechRecognition?: RecognitionConstructor;
      SpeechRecognition?: RecognitionConstructor;
    };
    const Recognition = browserWindow.SpeechRecognition ?? browserWindow.webkitSpeechRecognition;
    if (speechProvider === "browser" && !Recognition) {
      setStatus("Live speech recognition is unavailable on this device.");
      return;
    }

    let deepgramAccessToken: string | null = null;
    if (speechProvider === "deepgram") {
      try {
        const tokenResponse = await fetch("/api/deepgram/token", { method: "POST" });
        const tokenData = await tokenResponse.json() as { accessToken?: unknown; error?: string };
        if (!tokenResponse.ok) throw new Error("We couldn't start live transcription. Please try again.");
        if (typeof tokenData.accessToken !== "string") throw new Error("Live transcription is temporarily unavailable.");
        deepgramAccessToken = tokenData.accessToken;
      } catch (error) {
        setStatus("We couldn't start live transcription. Please try again.");
        return;
      }
    }

    let activeSessionId = sessionIdRef.current;
    if (activeSessionId === null) {
      try {
        const response = await fetch("/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: "Sunday Service", sourceLanguage: sourceMode, processingMode: "online" }),
        });
        if (!response.ok) throw new Error("Could not start the sermon session.");
        const created = await response.json() as { id: string };
        activeSessionId = created.id;
        sessionIdRef.current = created.id;
        projectorSessionRef.current = created.id;
        sequenceRef.current = 0;
        recentTranscriptsRef.current = [];
        projectedTranslationSequenceRef.current = 0;
        setSegments([]);
        setScriptureCandidates([]);
        spokenBibleVersionRef.current = null;
        scriptureTranscriptRef.current = { text: "" };
        scriptureDetectionSequenceRef.current += 1;
        if (scriptureDetectionTimerRef.current !== null) {
          window.clearTimeout(scriptureDetectionTimerRef.current);
          scriptureDetectionTimerRef.current = null;
        }
        if (scriptureTranscriptResetTimerRef.current !== null) {
          window.clearTimeout(scriptureTranscriptResetTimerRef.current);
          scriptureTranscriptResetTimerRef.current = null;
        }
        localStorage.removeItem("sermonbridge-live-segments");
        localStorage.removeItem("sermonbridge-projector-translation");
        localStorage.removeItem("sermonbridge-current-scripture");
        const channel = new BroadcastChannel("sermonbridge-projector");
        channel.postMessage({ type: "session-start", payload: created.id });
        channel.close();
        setSessionId(created.id);
      } catch {
        setStatus("We couldn't start the sermon session. Please try again.");
        return;
      }
    }

    if (saveAudioToR2 && recordingMimeType && !r2AudioRecorderRef.current) {
      try {
        startR2AudioRecording(activeStream, recordingMimeType);
      } catch {
        setStatus("We couldn't start the audio recording. Please check microphone access and try again.");
        return;
      }
    }

    if (speechProvider === "deepgram" && deepgramAccessToken) {
      startDeepgramStream(deepgramAccessToken, activeStream);
      return;
    }
    if (!Recognition) {
      setStatus("Live speech recognition is unavailable on this device.");
      return;
    }

    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    if (sourceMode === "fr") {
      recognition.lang = "fr-FR";
    } else if (sourceMode === "en") {
      recognition.lang = "en-US";
    } else {
      const savedDefault = localStorage.getItem("setting-default-language");
      recognition.lang = savedDefault === "French" ? "fr-FR" : "en-US";
    }
    recognition.onresult = (event) => {
      let interim = "";
      for (let index = event.resultIndex ?? 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) {
          const text = result[0].transcript.trim();
          pendingSegmentWritesRef.current = pendingSegmentWritesRef.current
            .then(() => addSegment(text))
            .catch(() => setStatus("A sermon update could not be saved"));
        } else {
          interim += result[0].transcript;
        }
      }
      setPartial(interim);
    };
    recognition.onerror = () => setStatus("We couldn't recognize speech. Please check your microphone and try again.");
    recognition.onend = () => {
      if (shouldListenRef.current) {
        try { recognition.start(); } catch { /* The recognition engine can already be active. */ }
      }
    };
    recognitionRef.current = recognition;
    try {
      shouldListenRef.current = true;
      recognition.start();
      if (r2AudioRecorderRef.current?.state === "paused") r2AudioRecorderRef.current.resume();
      setListening(true);
      setStatus("Listening");
    } catch {
      setStatus("We couldn't start speech recognition. Please try again.");
      shouldListenRef.current = false;
      recognitionRef.current = null;
    }
  }

  function startDeepgramStream(accessToken: string, audioStream: MediaStream) {
    const url = new URL("wss://api.deepgram.com/v1/listen");
    url.searchParams.set("model", "nova-3");
    url.searchParams.set("language", sourceMode === "fr" ? "fr" : sourceMode === "en" ? "en-US" : "multi");
    if (sourceMode === "auto") {
      url.searchParams.set("detect_language", "true");
      url.searchParams.set("language", "multi");
    } else {
      url.searchParams.set("language", sourceMode === "fr" ? "fr" : "en-US");
      url.searchParams.set("detect_language", "false");
    }
    url.searchParams.set("smart_format", "true");
    url.searchParams.set("punctuate", "true");
    url.searchParams.set("profanity_filter", "false");
    url.searchParams.set("filler_words", "false");
    url.searchParams.set("interim_results", "true");
    url.searchParams.set("utterance_end_ms", "1000");
    url.searchParams.set("endpointing", "350");
    const keyterms = [
      "Jesus", "Christ", "Lord", "God", "church", "Gospel",
      "Holy Spirit", "grace", "mercy", "Amen", "Seigneur",
      "Jésus", "Église",
    ];
    for (const keyterm of keyterms) url.searchParams.append("keyterm", keyterm);

    try {
      const socket = new WebSocket(url, ["bearer", accessToken]);
      deepgramSocketRef.current = socket;
      shouldListenRef.current = true;
      socket.onopen = () => {
        const mimeType = deepgramAudioMimeType();
        if (!mimeType) {
          setStatus("This device cannot provide a supported audio format.");
          shouldListenRef.current = false;
          socket.close();
          return;
        }

        try {
          const recorder = new MediaRecorder(audioStream, { mimeType });
          deepgramRecorderRef.current = recorder;
          recorder.ondataavailable = async (event) => {
            if (event.data.size === 0 || socket.readyState !== WebSocket.OPEN) return;
            try {
              const audio = await event.data.arrayBuffer();
              if (socket.readyState === WebSocket.OPEN) socket.send(audio);
            } catch {
              setStatus("Microphone audio could not be transmitted. Please reconnect.");
            }
          };
          recorder.onerror = () => setStatus("Microphone recording failed.");
          recorder.start(250);
          if (r2AudioRecorderRef.current?.state === "paused") r2AudioRecorderRef.current.resume();
          setListening(true);
          setStatus("Listening");
        } catch {
          setStatus("We couldn't start microphone recording.");
          socket.close();
        }
      };
      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data)) as {
            type?: string;
            is_final?: boolean;
            channel?: { alternatives?: Array<{ transcript?: string; confidence?: number; languages?: string[]; language?: string; detected_language?: string }> };
          };
          if (message.type === "UtteranceEnd") {
            if (pendingFinalTranscriptRef.current) {
              window.clearTimeout(pendingFinalTranscriptRef.current.timer);
              const pending = pendingFinalTranscriptRef.current;
              pendingFinalTranscriptRef.current = null;
              pendingSegmentWritesRef.current = pendingSegmentWritesRef.current
                .then(() => addSegment(pending.text, pending.language))
                .catch(() => setStatus("A sermon update could not be saved"));
            }
            return;
          }
          if (message.type !== "Results") return;
          const alternative = message.channel?.alternatives?.[0];
          let transcript = alternative?.transcript?.trim() ?? "";
          if (!transcript) return;
          if (message.is_final) {
            setPartial("");
            const fallbackText = lastFallbackTextRef.current;
            if (fallbackText) {
              lastFallbackTextRef.current = "";
              const remainingTranscript = removeTranscriptOverlap(fallbackText, transcript);
              if (remainingTranscript === "") return;
              if (remainingTranscript !== null) transcript = remainingTranscript;
            }
            const language = alternative?.detected_language
              ?? alternative?.language
              ?? alternative?.languages?.[0];
            if (interimFallbackRef.current) {
              window.clearTimeout(interimFallbackRef.current.timer);
              interimFallbackRef.current = null;
            }
            if (pendingFinalTranscriptRef.current) {
              window.clearTimeout(pendingFinalTranscriptRef.current.timer);
              const combined = mergeTranscriptChunks(pendingFinalTranscriptRef.current.text, transcript);
              pendingFinalTranscriptRef.current = {
                text: combined,
                language: language ?? pendingFinalTranscriptRef.current.language,
                timer: window.setTimeout(() => {
                  const pending = pendingFinalTranscriptRef.current;
                  pendingFinalTranscriptRef.current = null;
                  if (!pending) return;
                  pendingSegmentWritesRef.current = pendingSegmentWritesRef.current
                    .then(() => addSegment(pending.text, pending.language))
                    .catch(() => setStatus("A sermon update could not be saved"));
                }, FINAL_TRANSCRIPT_MERGE_DELAY_MS),
              };
            } else {
              pendingFinalTranscriptRef.current = {
                text: transcript,
                language,
                timer: window.setTimeout(() => {
                  const pending = pendingFinalTranscriptRef.current;
                  pendingFinalTranscriptRef.current = null;
                  if (!pending) return;
                  pendingSegmentWritesRef.current = pendingSegmentWritesRef.current
                    .then(() => addSegment(pending.text, pending.language))
                    .catch(() => setStatus("A sermon update could not be saved"));
                }, FINAL_TRANSCRIPT_MERGE_DELAY_MS),
              };
            }
          } else {
            setPartial(transcript);
            const language = alternative?.detected_language
              ?? alternative?.language
              ?? alternative?.languages?.[0];
            if (interimFallbackRef.current) {
              window.clearTimeout(interimFallbackRef.current.timer);
            }
            interimFallbackRef.current = {
              text: transcript,
              language,
              timer: window.setTimeout(() => {
                const pending = interimFallbackRef.current;
                interimFallbackRef.current = null;
                if (!pending || pending.text.length < 3) return;
                setPartial("");
                lastFallbackTextRef.current = pending.text;
                pendingSegmentWritesRef.current = pendingSegmentWritesRef.current
                  .then(() => addSegment(pending.text, pending.language))
                  .catch(() => setStatus("A sermon update could not be saved"));
              }, 1600),
            };
          }
        } catch {
          setStatus("We couldn't understand the live transcription response.");
        }
      };
      socket.onerror = () => setStatus("Live transcription connection interrupted. Check your internet connection.");
      socket.onclose = () => {
        const recorder = deepgramRecorderRef.current;
        if (recorder && recorder.state !== "inactive") recorder.stop();
        deepgramRecorderRef.current = null;
        deepgramSocketRef.current = null;
        setListening(false);
        if (shouldListenRef.current) {
          setStatus("Connection interrupted. Reconnecting...");
          if (reconnectTimerRef.current !== null) {
            window.clearTimeout(reconnectTimerRef.current);
          }
          reconnectTimerRef.current = window.setTimeout(() => {
            reconnectTimerRef.current = null;
            if (shouldListenRef.current) startDeepgramStream(accessToken, audioStream);
          }, 900);
        }
      };
    } catch {
      setStatus("We couldn't start live transcription. Please try again.");
    }
  }

  function addSegment(text: string, detectedLanguage?: string) {
    if (!text) return;
    const normalizedText = text.trim().replace(/\s+/g, " ");
    const activeSessionId = sessionIdRef.current;
    if (activeSessionId === null) {
      setStatus("No active sermon session; transcript was not saved");
      return;
    }
    const dedupeText = normalizeTranscriptForDuplicate(normalizedText);
    if (dedupeText && recentTranscriptsRef.current.some((item) =>
      item.sessionId === activeSessionId && item.text === dedupeText,
    )) return;
    const recentTranscript = { sessionId: activeSessionId, text: dedupeText };
    recentTranscriptsRef.current = [...recentTranscriptsRef.current, recentTranscript].slice(-20);
    window.setTimeout(() => {
      recentTranscriptsRef.current = recentTranscriptsRef.current.filter((item) => item !== recentTranscript);
    }, 3_000);
    const languageCode = detectedLanguage?.split("-")[0].toLowerCase();
    const language = languageCode === "fr"
      ? "fr"
      : languageCode === "en"
        ? "en"
        : sourceMode === "fr"
          ? "fr"
          : sourceMode === "en"
            ? "en"
            : inferTranscriptLanguage(normalizedText);
    setDetectedLanguage(language === "fr" ? "French" : "English");
    const target = targetMode === "fr" ? "fr" : targetMode === "en" ? "en" : (language === "en" ? "fr" : "en");
    const sequenceNumber = ++sequenceRef.current;
    const segment: Segment = {
      id: `${activeSessionId}-${sequenceNumber}`,
      sessionId: activeSessionId,
      sequenceNumber,
      originalLanguage: language,
      original: normalizedText,
      translated: "",
      translationPending: true,
      direction: `${language.toUpperCase()} → ${target.toUpperCase()}`,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const savedPromise = fetch("/api/segments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: activeSessionId,
        sequenceNumber,
        originalText: normalizedText,
        originalLanguage: language,
      }),
    }).then((saved) => {
      if (!saved.ok) throw new Error("Transcript could not be saved.");
    });
    const trackedSave = savedPromise.catch(() => {
      setStatus("We couldn't save a transcript segment. Please try again.");
    });
    pendingSegmentSavesRef.current = Promise.all([
      pendingSegmentSavesRef.current,
      trackedSave,
    ]).then(() => undefined);
    const context = segmentContextRef.current
      .filter((item) => item.language === language)
      .slice(-4)
      .map((item) => item.text)
      .join(" ")
      .slice(-1200);
    setSegments((current) => [...current, segment]);
    segmentContextRef.current = [
      ...segmentContextRef.current,
      { language, text: normalizedText },
    ].slice(-8);
    setPartial("");
    const storedSegments = JSON.parse(localStorage.getItem("sermonbridge-live-segments") ?? "[]") as Segment[];
    localStorage.setItem("sermonbridge-live-segments", JSON.stringify([...storedSegments, segment]));
    const translation = translateSegment(segment, target, context, savedPromise);
    pendingTranslationsRef.current = Promise.all([
      pendingTranslationsRef.current,
      translation,
    ]).then(() => undefined);
    scheduleScriptureDetection(normalizedText, activeSessionId);
    const scriptureSpeechChannel = new BroadcastChannel("sermonbridge-projector");
    scriptureSpeechChannel.postMessage({
      type: "scripture-speech",
      payload: normalizedText,
    });
    scriptureSpeechChannel.postMessage({
      type: SONG_SPEECH_COMMAND,
      payload: normalizedText,
    });
    scriptureSpeechChannel.close();
  }

  async function translateSegment(
    segment: Segment,
    targetLanguage: "en" | "fr",
    context: string,
    savedPromise: Promise<void>,
  ) {
    const markTranslationFailed = () => {
      setSegments((current) => current.map((item) => item.id === segment.id
        ? { ...item, translationPending: false }
        : item));
    };
    try {
      let translatedText = segment.original;
      if (segment.originalLanguage !== targetLanguage) {
        const response = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: segment.original,
            sourceLanguage: segment.originalLanguage,
            targetLanguage,
            context,
            provider: localStorage.getItem("setting-translation-provider") ?? "deepl",
          }),
        });
        const result = await response.json() as { translatedText?: unknown; error?: string };
        if (!response.ok) {
          markTranslationFailed();
          setStatus("The translation service is temporarily unavailable.");
          return;
        }
        if (typeof result.translatedText !== "string" || !result.translatedText) {
          throw new Error("Translation provider returned an empty translation.");
        }
        translatedText = result.translatedText;
      }

      setSegments((current) => current.map((item) => item.id === segment.id
        ? { ...item, translated: translatedText, translationPending: false }
        : item));
      const storedSegments = JSON.parse(localStorage.getItem("sermonbridge-live-segments") ?? "[]") as Segment[];
      localStorage.setItem("sermonbridge-live-segments", JSON.stringify(
        storedSegments.map((item) => item.id === segment.id
          ? { ...item, translated: translatedText, translationPending: false }
          : item),
      ));

      if (projectorSessionRef.current === segment.sessionId && segment.sequenceNumber >= projectedTranslationSequenceRef.current) {
        projectedTranslationSequenceRef.current = segment.sequenceNumber;
        localStorage.setItem("sermonbridge-projector-translation", translatedText);
      }
      if (projectorSessionRef.current === segment.sessionId) {
        const channel = new BroadcastChannel("sermonbridge-projector");
        channel.postMessage({
          type: "translation",
          payload: translatedText,
          segmentId: segment.id,
          sessionId: segment.sessionId,
          sequenceNumber: segment.sequenceNumber,
        });
        channel.close();
      }

      await savedPromise;
      const persisted = await fetch("/api/segments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: segment.sessionId,
          sequenceNumber: segment.sequenceNumber,
          translatedText,
          translationLanguage: targetLanguage,
        }),
      });
      if (!persisted.ok) throw new Error("Translation could not be saved.");
    } catch {
      markTranslationFailed();
      setStatus("Translation could not be generated or saved; manual correction remains available");
    }
  }

  async function getSpokenBibleVersionValue(version: SpokenBibleVersion) {
    if (bibleTranslationsRef.current.length === 0) {
      const response = await fetch("/api/bible/translations");
      const data = await response.json();
      if (!response.ok) throw new Error("We couldn't load the Bible translations.");
      bibleTranslationsRef.current = data.translations ?? [];
    }

    const translation = bibleTranslationsRef.current.find((item) =>
      item.abbreviation === version && item.source === "api.bible",
    ) ?? bibleTranslationsRef.current.find((item) => item.abbreviation === version);
    if (!translation) throw new Error(`${version} is not available in the configured Bible translations.`);
    return translation.value;
  }

  function scheduleScriptureDetection(text: string, activeSessionId: string) {
    const recent = scriptureTranscriptRef.current;
    const combinedText = recent.text ? `${recent.text} ${text}`.trim() : text;
    scriptureTranscriptRef.current = { text: combinedText.slice(-600) };
    if (scriptureTranscriptResetTimerRef.current !== null) {
      window.clearTimeout(scriptureTranscriptResetTimerRef.current);
    }
    scriptureTranscriptResetTimerRef.current = window.setTimeout(() => {
      scriptureTranscriptRef.current = { text: "" };
      scriptureTranscriptResetTimerRef.current = null;
    }, 4_000);

    const spokenVersion = detectSpokenBibleVersion(scriptureTranscriptRef.current.text);
    if (spokenVersion) spokenBibleVersionRef.current = spokenVersion;
    const requestSequence = ++scriptureDetectionSequenceRef.current;
    if (scriptureDetectionTimerRef.current !== null) {
      window.clearTimeout(scriptureDetectionTimerRef.current);
      scriptureDetectionTimerRef.current = null;
    }
    if (spokenVersion && isOnlySpokenBibleVersion(scriptureTranscriptRef.current.text)) {
      setStatus(`Using ${spokenVersion} for the next scripture reference`);
      return;
    }

    scriptureDetectionTimerRef.current = window.setTimeout(() => {
      scriptureDetectionTimerRef.current = null;
      void detectScriptures(
        scriptureTranscriptRef.current.text,
        text,
        activeSessionId,
        requestSequence,
      );
    }, spokenVersion ? 250 : 800);
  }

  async function detectScriptures(
    text: string,
    latestText: string,
    activeSessionId: string,
    requestSequence: number,
  ) {
    try {
      const spokenVersion = detectSpokenBibleVersion(text) ?? spokenBibleVersionRef.current;
      const bibleVersion = spokenVersion
        ? await getSpokenBibleVersionValue(spokenVersion)
        : localStorage.getItem("setting-bible-version") ?? "WEB";
      if (requestSequence !== scriptureDetectionSequenceRef.current) return;
      const searchScriptures = async (query: string) => {
        const response = await fetch(`/api/bible/search?q=${encodeURIComponent(query)}&version=${encodeURIComponent(bibleVersion)}&includeQuotations=false`);
        const result = await response.json();
        if (!response.ok) throw new Error("We couldn't find that Bible passage.");
        return result;
      };
      const recentData = await searchScriptures(latestText);
      if (requestSequence !== scriptureDetectionSequenceRef.current) return;
      const recentHasSpecificVerse = (recentData.references ?? [])
        .some((reference: { startVerse?: number | null }) => reference.startVerse !== null);
      const data = recentHasSpecificVerse || latestText === text
        ? recentData
        : await searchScriptures(text);
      if (requestSequence !== scriptureDetectionSequenceRef.current) return;
      const projectableMatches = (data.matches ?? []).filter((match: { verses?: unknown[] }) => match.verses?.length);
      const projectableMatch = projectableMatches[projectableMatches.length - 1];
      if (projectableMatch) {
        const reference = projectableMatch.reference.normalized;
        const matchWithVersion: ScriptureCandidate = {
          ...projectableMatch,
          lookupVersion: bibleVersion,
        };
        setScriptureCandidates([matchWithVersion]);
        if (localStorage.getItem("setting-auto-project") !== "false") {
          projectScripture(matchWithVersion);
          setStatus(`Scripture detected: ${reference} · ${matchWithVersion.translation}`);
        } else {
          setStatus(`Scripture detected for review: ${reference} · ${matchWithVersion.translation}`);
        }
      } else if (data.references?.length) {
        setStatus(`Reference detected, but no passage was found in ${bibleVersion}`);
      }

      for (const reference of data.references ?? []) {
        if (requestSequence !== scriptureDetectionSequenceRef.current) return;
        try {
          const detected = await fetch("/api/scriptures", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sessionId: activeSessionId,
              book: reference.book,
              chapter: reference.chapter,
              startVerse: reference.startVerse,
              endVerse: reference.endVerse,
              confidence: reference.confidence,
              method: "reference-parser",
            }),
          });
          if (!detected.ok) throw new Error("Scripture detection could not be saved.");
        } catch {
          if (requestSequence === scriptureDetectionSequenceRef.current) {
            setStatus("Scripture displayed, but the reference could not be saved to session history");
          }
        }
      }
    } catch {
      if (requestSequence === scriptureDetectionSequenceRef.current) {
        const spokenVersion = detectSpokenBibleVersion(text) ?? spokenBibleVersionRef.current;
        setStatus(spokenVersion
          ? `We couldn't find the spoken ${spokenVersion} passage.`
          : "We couldn't find that Bible passage. Please try again.");
      }
    }
  }

  async function stopRecognitionAndWait() {
    lastFallbackTextRef.current = "";
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (interimFallbackRef.current) {
      window.clearTimeout(interimFallbackRef.current.timer);
      interimFallbackRef.current = null;
    }
    if (pendingFinalTranscriptRef.current) {
      window.clearTimeout(pendingFinalTranscriptRef.current.timer);
      pendingFinalTranscriptRef.current = null;
    }
    const recorder = deepgramRecorderRef.current;
    const socket = deepgramSocketRef.current;
    if (recorder && recorder.state !== "inactive") {
      await new Promise<void>((resolve) => {
        recorder.addEventListener("stop", () => resolve(), { once: true });
        recorder.stop();
      });
    }
    if (socket) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "CloseStream" }));
        await new Promise<void>((resolve) => {
          const timeout = window.setTimeout(resolve, 1500);
          socket.addEventListener("close", () => {
            window.clearTimeout(timeout);
            resolve();
          }, { once: true });
        });
      }
      socket.close();
      deepgramSocketRef.current = null;
      deepgramRecorderRef.current = null;
    }

    const recognition = recognitionRef.current;
    if (recognition) {
      await new Promise<void>((resolve) => {
        const onEnd = recognition.onend;
        recognition.onend = () => {
          onEnd?.();
          recognition.onend = onEnd;
          resolve();
        };
        try {
          recognition.stop();
        } catch {
          recognition.onend = onEnd;
          resolve();
        }
      });
      recognitionRef.current = null;
    }
    await pendingSegmentWritesRef.current;
    await Promise.all([pendingSegmentSavesRef.current, pendingTranslationsRef.current]);
  }

  async function pauseListening() {
    shouldListenRef.current = false;
    await stopRecognitionAndWait();
    if (r2AudioRecorderRef.current?.state === "recording") r2AudioRecorderRef.current.pause();
    setListening(false);
    setStatus("Listening paused");
  }

  async function stopListening() {
    shouldListenRef.current = false;
    await stopRecognitionAndWait();
    setListening(false);
    setPartial("");
    const activeSessionId = sessionIdRef.current;
    let audioSaved = false;
    if (activeSessionId && r2AudioRecorderRef.current) {
      try {
        const blob = await stopR2AudioRecording();
        pendingAudioRecordingRef.current = {
          sessionId: activeSessionId,
          contentType: blob.type || "audio/webm",
          blob,
        };
        setHasPendingAudioRecording(true);
        audioSaved = await uploadPendingAudioRecording();
      } catch (error) {
        setAudioUploadMessage("We couldn't complete the audio recording. Please try again.");
      }
    }
    if (activeSessionId !== null) {
      try {
        const response = await fetch("/api/sessions", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: activeSessionId, action: "finish" }),
        });
        if (!response.ok) throw new Error("Could not finish sermon session.");
        sessionIdRef.current = null;
        setSessionId(null);
        const channel = new BroadcastChannel("sermonbridge-projector");
        channel.postMessage({ type: "session-stop", payload: activeSessionId });
        channel.close();
      } catch {
        setStatus("The service stopped, but your session summary could not be completed. Please try again.");
        return;
      }

    }
    setStatus(audioSaved
      ? "Service stopped; your audio recording was saved."
      : pendingAudioRecordingRef.current
        ? "Service stopped; the audio upload can be retried below."
        : "Service stopped");
  }

  useEffect(() => {
    const channel = new BroadcastChannel("sermonbridge-projector");
    channel.onmessage = (event) => {
      if (event.data?.type === "session-start" && typeof event.data.payload === "string") {
        sessionIdRef.current = event.data.payload;
        projectorSessionRef.current = event.data.payload;
        sequenceRef.current = 0;
        projectedTranslationSequenceRef.current = 0;
        setSessionId(event.data.payload);
        setSegments([]);
        setStatus("Remote live session connected");
      }
      if (event.data?.type === "session-stop" && event.data.payload === sessionIdRef.current) {
        shouldListenRef.current = false;
        void stopRecognitionAndWait();
        setListening(false);
        sessionIdRef.current = null;
        projectorSessionRef.current = null;
        setSessionId(null);
        setStatus("Remote live session stopped");
      }
    };
    return () => channel.close();
  }, []);

  function clearTranscript() {
    setSegments([]);
    lastFallbackTextRef.current = "";
    recentTranscriptsRef.current = [];
    segmentContextRef.current = [];
    if (pendingFinalTranscriptRef.current) {
      window.clearTimeout(pendingFinalTranscriptRef.current.timer);
      pendingFinalTranscriptRef.current = null;
    }
    if (interimFallbackRef.current) {
      window.clearTimeout(interimFallbackRef.current.timer);
      interimFallbackRef.current = null;
    }
    setPartial("");
    localStorage.removeItem("sermonbridge-live-segments");
    localStorage.removeItem("sermonbridge-projector-translation");
    scriptureTranscriptRef.current = { text: "" };
    spokenBibleVersionRef.current = null;
    scriptureDetectionSequenceRef.current += 1;
    if (scriptureDetectionTimerRef.current !== null) {
      window.clearTimeout(scriptureDetectionTimerRef.current);
      scriptureDetectionTimerRef.current = null;
    }
    if (scriptureTranscriptResetTimerRef.current !== null) {
      window.clearTimeout(scriptureTranscriptResetTimerRef.current);
      scriptureTranscriptResetTimerRef.current = null;
    }
    const channel = new BroadcastChannel("sermonbridge-projector");
    channel.postMessage({ type: "clear-translations" });
    channel.close();
  }

  function projectScripture(scripture: ScriptureCandidate) {
    if (scripture.source === "api.bible") {
      localStorage.removeItem("sermonbridge-current-scripture");
    } else {
      localStorage.setItem("sermonbridge-current-scripture", JSON.stringify(scripture));
    }
    window.dispatchEvent(new CustomEvent("sermonbridge-scripture", { detail: scripture }));
    const channel = new BroadcastChannel("sermonbridge-projector");
    channel.postMessage({ type: "scripture", payload: scripture });
    channel.close();
  }

  const laptopMicrophone = findLaptopMicrophone(devices);
  const otherMicrophones = devices.filter((device) =>
    device.deviceId !== "default" && device.deviceId !== laptopMicrophone?.deviceId,
  );

  return (
    <AppShell>
      <ScrollReveal className="mb-4 sm:mb-5">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex min-w-0 items-center gap-3 sm:gap-6">
          <div className="min-w-0">
            <span className="text-sm font-semibold">Sunday Service</span>
            {sessionId !== null && <span className="ml-2 text-[10px] text-slate-400">Service #{sessionId.slice(0, 8)}</span>}
          </div>
          <span className="h-5 w-px bg-slate-200" />
          <span className="min-w-0 truncate text-xs text-slate-500">{status}</span>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center sm:gap-3">
          <select value={sourceMode} onChange={async (event) => {
            const nextMode = event.target.value;
            localStorage.setItem("setting-live-source-language", nextMode);
            window.dispatchEvent(new Event(LIVE_SETTINGS_CHANGED_EVENT));
            if (listening) {
              shouldListenRef.current = false;
              await stopRecognitionAndWait();
              if (r2AudioRecorderRef.current?.state === "recording") r2AudioRecorderRef.current.pause();
              setListening(false);
              setStatus("Source language changed. Start listening again.");
            }
          }} className="h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:h-9">
            <option value="auto">Auto-detect supported language</option><option value="en">English source</option><option value="fr">French source</option>
          </select>
          <select value={targetMode} onChange={(event) => setTargetModeOverride(event.target.value)} className="h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:h-9">
            <option value="opposite">Automatic two-way (EN ↔ FR)</option><option value="fr">French only</option><option value="en">English only</option>
          </select>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          For song lyrics in other languages, choose Deepgram in Settings and keep source language on Auto-detect. Language availability depends on the transcription model.
        </p>
      </div>
      </ScrollReveal>

      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_260px] sm:gap-5">
        <ScrollReveal className="min-w-0">
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white">
          <div className="flex h-14 items-center justify-between border-b border-slate-100 px-5">
            <div><h2 className="text-sm font-semibold">Original transcription</h2><p className="mt-0.5 text-[11px] text-slate-400">Language: {detectedLanguage}</p></div>
            <Languages className="h-4 w-4 text-slate-400" />
          </div>
          <div className="h-[320px] space-y-4 overflow-auto p-4 scrollbar-thin sm:h-[405px] sm:p-5">
            {segments.length === 0 && <p className="text-sm text-slate-400">Start listening to capture the sermon.</p>}
            {segments.map((segment) => (
              <div key={segment.id} className="border-l-2 border-slate-200 pl-3">
                <p className="text-sm leading-7 text-slate-800">{segment.original}</p>
                <span className="mt-1 block text-[10px] uppercase tracking-wider text-slate-400">{segment.time}</span>
              </div>
            ))}
            {partial && <p className="border-l-2 border-[#c9a86a] pl-3 text-sm italic text-slate-400">{partial}</p>}
          </div>
        </section>
        </ScrollReveal>

        <ScrollReveal className="min-w-0">
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white">
          <div className="flex h-14 items-center justify-between border-b border-slate-100 px-5">
            <div><h2 className="text-sm font-semibold">Translated speech</h2><p className="mt-0.5 text-[11px] text-slate-400">Automatic French ↔ English translation</p></div>
            <Languages className="h-4 w-4 text-slate-400" />
          </div>
          <div className="h-[320px] space-y-4 overflow-auto p-4 scrollbar-thin sm:h-[405px] sm:p-5">
            {segments.length === 0 && <p className="text-sm text-slate-400">Translated text will appear here.</p>}
            {segments.map((segment) => (
              <div key={segment.id} className="border-l-2 border-[#d6bc85] pl-3">
                {segment.translated ? <p className="text-sm leading-7 text-slate-800">{segment.translated}</p> : segment.translationPending ? (
                  <p role="status" className="text-xs text-slate-400">Translating…</p>
                ) : (
                  <div>
                    <p className="text-xs text-slate-400">Configure translation to generate this language.</p>
                    <input aria-label="Manual translation" placeholder="Enter a manual correction" className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" onBlur={async (event) => {
                      const value = event.target.value;
                      if (!value.trim()) return;
                      const response = await fetch("/api/segments", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          sessionId: segment.sessionId,
                          sequenceNumber: segment.sequenceNumber,
                          translatedText: value,
                          translationLanguage: segment.direction.endsWith("FR") ? "fr" : "en",
                        }),
                      });
                      if (!response.ok) {
                        setStatus("Manual translation could not be saved");
                        return;
                      }
                      setSegments((current) => current.map((item) => item.id === segment.id
                        ? { ...item, translated: value, translationPending: false }
                        : item));
                      const storedSegments = JSON.parse(localStorage.getItem("sermonbridge-live-segments") ?? "[]") as Segment[];
                      localStorage.setItem("sermonbridge-live-segments", JSON.stringify(
                        storedSegments.map((item) => item.id === segment.id
                          ? { ...item, translated: value, translationPending: false }
                          : item),
                      ));
                      localStorage.setItem("sermonbridge-projector-translation", value);
                      const channel = new BroadcastChannel("sermonbridge-projector");
                      channel.postMessage({
                        type: "translation",
                        payload: value,
                        segmentId: segment.id,
                        sessionId: segment.sessionId,
                        sequenceNumber: segment.sequenceNumber,
                      });
                      channel.close();
                    }} />
                  </div>
                )}
                <span className="mt-1 block text-[10px] uppercase tracking-wider text-slate-400">{segment.direction}</span>
              </div>
            ))}
          </div>
        </section>
        </ScrollReveal>

        <ScrollReveal className="min-w-0 md:col-span-2 xl:col-span-1" delay={0.08}>
        <aside className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-1 sm:gap-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-semibold"><span>Audio input</span><Volume2 className="h-4 w-4 text-slate-400" /></div>
            <select value={deviceId} disabled={sessionId !== null} onChange={(event) => {
              const nextDeviceId = event.target.value;
              userSelectedMicrophoneRef.current = true;
              setDeviceId(nextDeviceId);
              if (nextDeviceId) localStorage.setItem("setting-microphone-device-id", nextDeviceId);
              else localStorage.removeItem("setting-microphone-device-id");
            }} className="mt-3 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs disabled:opacity-50">
              <option value={laptopMicrophone?.deviceId ?? ""}>
                {laptopMicrophone ? `Laptop microphone (default) · ${laptopMicrophone.label}` : "System default microphone"}
              </option>
              {otherMicrophones.map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>
              ))}
            </select>
            <button onClick={connectMicrophone} disabled={listening || sessionId !== null} className="mt-3 h-9 w-full rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-50">
              {listening ? "Microphone in use" : stream ? "Reconnect microphone" : "Connect microphone"}
            </button>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">
              {laptopMicrophone && deviceId === laptopMicrophone.deviceId
                ? "The built-in microphone is selected by default. Other connected microphones are available in this list."
                : "Tap Start to allow microphone access and begin listening. You can choose another input from this list."}
            </p>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.min(100, level)}%` }} /></div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <span className="text-xs font-semibold">Service controls</span>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button onClick={startListening} aria-label="Start live sermon and translation" disabled={listening || audioUploadPending || hasPendingAudioRecording} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-[#01897d] text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"><Play className="h-3.5 w-3.5" /> Start</button>
              <button onClick={pauseListening} disabled={!listening} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 text-xs font-semibold disabled:opacity-50"><Pause className="h-3.5 w-3.5" /> Pause</button>
              <button onClick={stopListening} disabled={audioUploadPending} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 text-xs font-semibold disabled:opacity-50"><Square className="h-3.5 w-3.5" /> Stop</button>
              <button onClick={clearTranscript} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 text-xs font-semibold"><RotateCcw className="h-3.5 w-3.5" /> Clear</button>
            </div>
            <label className="mt-4 flex items-start gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={saveAudioToR2}
                disabled={r2Configured !== true || listening || sessionId !== null || audioUploadPending || hasPendingAudioRecording}
                onChange={(event) => setSaveAudioToR2(event.target.checked)}
                className="mt-0.5 accent-emerald-700 disabled:opacity-50"
              />
              <span>Save sermon audio</span>
            </label>
            <p className="mt-1 pl-5 text-[11px] leading-5 text-slate-500">
              {r2Configured === true
                ? "Off by default. When enabled, audio uploads after you stop. Keep this page open until the upload finishes."
                : r2ConfigurationMessage}
            </p>
            {audioUploadMessage && <p role="status" className="mt-3 text-[11px] leading-5 text-slate-600">{audioUploadMessage}</p>}
            {hasPendingAudioRecording && (
              <button
                type="button"
                onClick={() => void uploadPendingAudioRecording()}
                disabled={audioUploadPending}
                className="mt-2 h-9 w-full rounded-lg border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-900 disabled:opacity-50"
              >
                {audioUploadPending ? "Uploading..." : "Retry audio upload"}
              </button>
            )}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <span className="text-xs font-semibold">Scripture matches</span>
            <div className="mt-3 space-y-3">
              {scriptureCandidates.length === 0 && <p className="text-xs leading-5 text-slate-400">Confirmed scripture references appear here. General spoken phrases are not projected as quotations.</p>}
              {scriptureCandidates.map((candidate) => (
                <div key={`${candidate.reference.normalized}-${candidate.translation}`} className="border-t border-slate-100 pt-3 first:border-0 first:pt-0">
                  <p className="text-xs font-semibold text-slate-700">{candidate.reference.normalized}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{candidate.translation}</p>
                  {candidate.confidence !== undefined && <p className="mt-1 text-[11px] text-slate-400">Quotation match · {Math.round(candidate.confidence * 100)}%</p>}
                  <button onClick={() => {
                    projectScripture(candidate);
                    setStatus(`Projected ${candidate.reference.normalized}`);
                  }} className="mt-2 h-8 w-full rounded-md border border-slate-200 text-[11px] font-semibold text-slate-600">Confirm & project</button>
                </div>
              ))}
            </div>
          </div>
          <button type="button" onClick={() => window.dispatchEvent(new Event("sermonbridge-open-projector-output"))} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"><MonitorUp className="h-4 w-4" /> Send to projector display</button>
        </aside>
        </ScrollReveal>
      </div>
    </AppShell>
  );
}
