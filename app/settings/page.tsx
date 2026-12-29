"use client";

import { useCallback, useEffect, useState } from "react";
import { Save } from "lucide-react";
import { AppShell } from "../components/app-shell";
import { ScrollReveal } from "../components/scroll-reveal";
import { ProjectorThemePreview } from "../components/projector-theme-preview";
import {
  DEFAULT_PROJECTOR_FONT,
  DEFAULT_PROJECTOR_FONT_SIZE,
  DEFAULT_PROJECTOR_FONT_WEIGHT,
  DEFAULT_PROJECTOR_THEME,
  isProjectorFontId,
  isProjectorFontSize,
  isProjectorFontWeight,
  isProjectorThemeId,
  MAX_PROJECTOR_FONT_SIZE,
  MIN_PROJECTOR_FONT_SIZE,
  PROJECTOR_FONT_SIZE_STEP,
  PROJECTOR_FONT_SIZE_STORAGE_KEY,
  PROJECTOR_FONT_WEIGHT_OPTIONS,
  PROJECTOR_FONT_WEIGHT_STORAGE_KEY,
  PROJECTOR_FONT_STORAGE_KEY,
  PROJECTOR_FONTS,
  PROJECTOR_THEME_STORAGE_KEY,
  PROJECTOR_THEMES,
  type ProjectorFontId,
  type ProjectorThemeId,
} from "@/lib/projector-themes";

export default function SettingsPage() {
  const [churchName, setChurchName] = useState("Sermon Bridge");
  const [defaultLanguage, setDefaultLanguage] = useState("French");
  const [bibleVersion, setBibleVersion] = useState("WEB");
  const [translationProvider, setTranslationProvider] = useState("deepl");
  const [speechProvider, setSpeechProvider] = useState("deepgram");
  const [projectorTheme, setProjectorTheme] = useState<ProjectorThemeId>(DEFAULT_PROJECTOR_THEME);
  const [projectorFont, setProjectorFont] = useState<ProjectorFontId>(DEFAULT_PROJECTOR_FONT);
  const [projectorFontSize, setProjectorFontSize] = useState(DEFAULT_PROJECTOR_FONT_SIZE);
  const [projectorFontWeight, setProjectorFontWeight] = useState(DEFAULT_PROJECTOR_FONT_WEIGHT);
  const [bibleTranslations, setBibleTranslations] = useState<Array<{ abbreviation: string; name: string; value?: string }>>([]);
  const [serviceStatus, setServiceStatus] = useState<{
    database?: string;
    pendingSync?: number;
    providers?: { deepl?: boolean; googleTranslate?: boolean; deepgram?: boolean; bibleApi?: boolean };
  }>({});
  const [deepgramTestState, setDeepgramTestState] = useState<"idle" | "checking" | "ready" | "failed">("idle");
  const [deepgramTestMessage, setDeepgramTestMessage] = useState("");
  const [r2Status, setR2Status] = useState<{ configured: boolean; reachable: boolean } | null>(null);
  const [r2StatusUnavailable, setR2StatusUnavailable] = useState(false);
  const [checkingR2, setCheckingR2] = useState(true);
  const [autoProject, setAutoProject] = useState(true);
  const [saved, setSaved] = useState(false);
  const [settingsError, setSettingsError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setChurchName(localStorage.getItem("setting-church-name") ?? "Sermon Bridge");
      setDefaultLanguage(localStorage.getItem("setting-default-language") ?? "French");
      setBibleVersion(localStorage.getItem("setting-bible-version") ?? "WEB");
      setTranslationProvider(localStorage.getItem("setting-translation-provider") ?? "deepl");
      setSpeechProvider(localStorage.getItem("setting-speech-provider") ?? "deepgram");
      setAutoProject(localStorage.getItem("setting-auto-project") !== "false");
      const savedTheme = localStorage.getItem(PROJECTOR_THEME_STORAGE_KEY);
      if (isProjectorThemeId(savedTheme)) setProjectorTheme(savedTheme);
      const savedFont = localStorage.getItem(PROJECTOR_FONT_STORAGE_KEY);
      if (isProjectorFontId(savedFont)) setProjectorFont(savedFont);
      const savedFontSize = Number(localStorage.getItem(PROJECTOR_FONT_SIZE_STORAGE_KEY));
      if (isProjectorFontSize(savedFontSize)) setProjectorFontSize(savedFontSize);
      const savedFontWeight = Number(localStorage.getItem(PROJECTOR_FONT_WEIGHT_STORAGE_KEY));
      if (isProjectorFontWeight(savedFontWeight)) setProjectorFontWeight(savedFontWeight);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    fetch("/api/bible/translations").then(async (response) => {
      if (!response.ok) throw new Error("Could not load installed Bible translations.");
      return response.json();
    }).then((data) => setBibleTranslations(data.translations ?? [])).catch(() => {
      setSettingsError("Could not load installed Bible translations.");
    });
  }, []);

  useEffect(() => {
    fetch("/api/status").then(async (response) => {
      if (!response.ok) throw new Error("Could not check connected services.");
      return response.json();
    }).then(setServiceStatus).catch(() => {
      setSettingsError("Could not check connected service status.");
    });
  }, []);

  const checkR2Connection = useCallback(async () => {
    setCheckingR2(true);
    setR2StatusUnavailable(false);
    try {
      const response = await fetch("/api/storage/status", { cache: "no-store" });
      if (!response.ok) throw new Error("Could not check audio recording availability.");
      const data: unknown = await response.json();
      if (
        !data ||
        typeof data !== "object" ||
        !("configured" in data) ||
        typeof data.configured !== "boolean" ||
        !("reachable" in data) ||
        typeof data.reachable !== "boolean"
      ) {
        throw new Error("The audio recording status could not be read.");
      }
      setR2Status({ configured: data.configured, reachable: data.reachable });
    } catch (error) {
      console.error("Could not check Cloudflare R2 status.", error);
      setR2Status(null);
      setR2StatusUnavailable(true);
    } finally {
      setCheckingR2(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkR2Connection();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [checkR2Connection]);

  function save() {
    localStorage.setItem("setting-church-name", churchName);
    localStorage.setItem("setting-default-language", defaultLanguage);
    localStorage.setItem("setting-bible-version", bibleVersion);
    localStorage.setItem("setting-translation-provider", translationProvider);
    localStorage.setItem("setting-speech-provider", speechProvider);
    localStorage.setItem("setting-auto-project", String(autoProject));
    localStorage.setItem(PROJECTOR_THEME_STORAGE_KEY, projectorTheme);
    localStorage.setItem(PROJECTOR_FONT_STORAGE_KEY, projectorFont);
    localStorage.setItem(PROJECTOR_FONT_SIZE_STORAGE_KEY, String(projectorFontSize));
    localStorage.setItem(PROJECTOR_FONT_WEIGHT_STORAGE_KEY, String(projectorFontWeight));
    const channel = new BroadcastChannel("sermonbridge-projector");
    channel.postMessage({ type: "theme", payload: projectorTheme });
    channel.postMessage({
      type: "typography",
      payload: { fontId: projectorFont, fontSize: projectorFontSize, fontWeight: projectorFontWeight },
    });
    channel.close();
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  }

  async function testDeepgramConnection() {
    setDeepgramTestState("checking");
    setDeepgramTestMessage("");
    try {
      const response = await fetch("/api/deepgram/token", { method: "POST", cache: "no-store" });
      if (!response.ok) {
        setDeepgramTestState("failed");
        setDeepgramTestMessage(
          response.status === 503
            ? "DEEPGRAM_API_KEY is not configured on this server."
            : `Token request failed (HTTP ${response.status}). Verify the key has Member-level authorization and check Vercel function logs.`,
        );
        return;
      }

      const result = await response.json() as { accessToken?: unknown };
      if (typeof result.accessToken !== "string" || !result.accessToken) {
        throw new Error("Deepgram returned an invalid token response.");
      }
      setDeepgramTestState("ready");
      setDeepgramTestMessage("Deepgram can issue a temporary token. Live transcription is ready.");
    } catch (error) {
      console.error("Could not test Deepgram token generation.", error);
      setDeepgramTestState("failed");
      setDeepgramTestMessage("Could not complete the token test. Check the connection and Vercel function logs.");
    }
  }

  const selectedTheme = PROJECTOR_THEMES.find((theme) => theme.id === projectorTheme) ?? PROJECTOR_THEMES[0];
  const selectedFont = PROJECTOR_FONTS.find((font) => font.id === projectorFont) ?? PROJECTOR_FONTS[0];
  const r2ConnectionLabel = checkingR2
    ? "Checking…"
    : r2StatusUnavailable
      ? "Status unavailable"
      : !r2Status?.configured
        ? "Not configured"
        : r2Status.reachable
          ? "Connected"
          : "Configured, not reachable";
  const r2ConnectionClass = r2Status?.configured && r2Status.reachable && !checkingR2
    ? "text-emerald-700"
    : r2Status?.configured && !r2Status.reachable && !checkingR2
      ? "text-amber-700"
      : r2StatusUnavailable
        ? "text-red-700"
        : "text-slate-400";

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[820px] space-y-4 sm:space-y-5">
        <ScrollReveal>
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 className="text-sm font-semibold">General</h2>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">Church name<input value={churchName} onChange={(event) => setChurchName(event.target.value)} className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal" /></label>
            <label className="text-xs font-semibold text-slate-600">Default translation target<select value={defaultLanguage} onChange={(event) => setDefaultLanguage(event.target.value)} className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"><option>French</option><option>English</option><option>Automatic</option></select></label>
            <label className="text-xs font-semibold text-slate-600">Default Bible version<select value={bibleVersion} onChange={(event) => setBibleVersion(event.target.value)} className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal">{bibleTranslations.map((translation) => <option key={translation.value ?? translation.abbreviation} value={translation.value ?? translation.abbreviation}>{translation.name} ({translation.abbreviation})</option>)}</select></label>
            <label className="text-xs font-semibold text-slate-600">Translation service<select value={translationProvider} onChange={(event) => setTranslationProvider(event.target.value)} className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"><option value="deepl">Primary translation</option><option value="google">Alternative translation</option></select></label>
            <label className="text-xs font-semibold text-slate-600">Speech recognition<select value={speechProvider} onChange={(event) => setSpeechProvider(event.target.value)} className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"><option value="deepgram">Deepgram multilingual live transcription</option><option value="browser">Built-in recognition (English/French)</option></select></label>
            <label className="flex items-end gap-3 pb-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={autoProject} onChange={(event) => setAutoProject(event.target.checked)} /> Automatically project confirmed references</label>
          </div>
        </section>
        </ScrollReveal>
        <ScrollReveal>
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold">Projector design</h2>
              <p className="mt-1 text-xs text-slate-500">Choose a visual style for sermon text and scripture.</p>
            </div>
            <p className="text-[11px] text-slate-400">Applied when you save settings</p>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PROJECTOR_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                aria-pressed={projectorTheme === theme.id}
                onClick={() => setProjectorTheme(theme.id)}
                className={`rounded-xl border p-2 text-left transition ${
                  projectorTheme === theme.id
                    ? "border-[#01897d] ring-2 ring-[#01897d]/15"
                    : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <div
                  className="relative flex h-28 flex-col items-center justify-center overflow-hidden rounded-lg px-4 text-center"
                  style={{
                    background: theme.background,
                    color: theme.foreground,
                    fontFamily: theme.fontFamily,
                  }}
                >
                  <ProjectorThemePreview themeId={theme.id} accent={theme.accent} />
                  <span className="relative z-10 text-sm font-medium drop-shadow-lg">Sermon text preview</span>
                  <span className="relative z-10 mt-2 text-[9px] font-semibold uppercase tracking-[0.2em] drop-shadow-lg" style={{ color: theme.accent }}>Scripture reference</span>
                </div>
                <div className="flex items-start justify-between gap-2 px-2 py-2.5">
                  <div>
                    <span className="block text-xs font-semibold text-slate-800">{theme.name}</span>
                    <span className="mt-0.5 block text-[11px] text-slate-500">{theme.description}</span>
                  </div>
                  {projectorTheme === theme.id && <span className="mt-0.5 text-[10px] font-semibold text-[#01897d]">Selected</span>}
                </div>
              </button>
            ))}
          </div>
        </section>
        </ScrollReveal>
        <ScrollReveal>
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold">Projector typography</h2>
              <p className="mt-1 text-xs text-slate-500">Choose a display font and scale sermon and scripture text for your screen.</p>
            </div>
            <p className="text-[11px] text-slate-400">Applied when you save settings</p>
          </div>
          <div className="mt-5">
            <fieldset>
              <legend className="text-xs font-semibold text-slate-600">Projected font</legend>
              <p className="mt-1 text-[11px] text-slate-500">These fonts are bundled with the app for consistent previews and projection. Script styles work best for short phrases.</p>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {PROJECTOR_FONTS.map((font) => (
                  <button
                    key={font.id}
                    type="button"
                    aria-pressed={projectorFont === font.id}
                    onClick={() => setProjectorFont(font.id)}
                    className={`min-h-[92px] rounded-lg border p-3 text-left transition ${
                      projectorFont === font.id
                        ? "border-[#01897d] bg-[#f7faf8] ring-2 ring-[#01897d]/10"
                        : "border-slate-200 bg-white hover:border-slate-400"
                    }`}
                    style={{ fontFamily: font.fontFamily ?? selectedTheme.fontFamily }}
                  >
                    <span className="block text-[10px] font-medium text-slate-500">{font.category}</span>
                    <span className="mt-1 block text-2xl leading-none text-slate-900">Aa</span>
                    <span className="mt-2 block text-xs font-semibold text-slate-800">{font.name}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="mt-5 grid gap-5 md:grid-cols-[minmax(0,1.2fr)_minmax(250px,0.8fr)]">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="projector-font-size" className="text-xs font-semibold text-slate-600">Projected font size</label>
                  <output htmlFor="projector-font-size" className="text-sm font-semibold text-[#01897d]">{projectorFontSize}%</output>
                </div>
                <input
                  id="projector-font-size"
                  type="range"
                  min={MIN_PROJECTOR_FONT_SIZE}
                  max={MAX_PROJECTOR_FONT_SIZE}
                  step={PROJECTOR_FONT_SIZE_STEP}
                  value={projectorFontSize}
                  onChange={(event) => setProjectorFontSize(Number(event.target.value))}
                  aria-describedby="projector-font-size-help"
                  className="mt-4 w-full accent-[#01897d]"
                />
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>Smaller</span>
                  <span>Default</span>
                  <span>Larger</span>
                </div>
                <p id="projector-font-size-help" className="mt-2 text-[11px] leading-5 text-slate-500">Scales sermon and scripture text while keeping it responsive to the projector screen.</p>
                <div className="mt-5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="projector-font-weight" className="text-xs font-semibold text-slate-600">Projected font weight</label>
                    <output htmlFor="projector-font-weight" className="text-sm font-semibold text-[#01897d]">
                      {projectorFontWeight} · {PROJECTOR_FONT_WEIGHT_OPTIONS.find((option) => option.value === projectorFontWeight)?.label}
                    </output>
                  </div>
                  <input
                    id="projector-font-weight"
                    type="range"
                    min={PROJECTOR_FONT_WEIGHT_OPTIONS[0].value}
                    max={PROJECTOR_FONT_WEIGHT_OPTIONS[PROJECTOR_FONT_WEIGHT_OPTIONS.length - 1].value}
                    step={100}
                    value={projectorFontWeight}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      if (isProjectorFontWeight(value)) setProjectorFontWeight(value);
                    }}
                    aria-valuetext={`${projectorFontWeight} ${PROJECTOR_FONT_WEIGHT_OPTIONS.find((option) => option.value === projectorFontWeight)?.label}`}
                    aria-describedby="projector-font-weight-help"
                    className="mt-4 w-full accent-[#01897d]"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Light</span>
                    <span>Regular</span>
                    <span>Black</span>
                  </div>
                  <p id="projector-font-weight-help" className="mt-2 text-[11px] leading-5 text-slate-500">Adjusts the thickness of projected sermon and scripture text.</p>
                </div>
              </div>
              <div
                className="flex min-h-20 flex-col justify-center rounded-lg px-4 py-3"
                style={{
                  background: selectedTheme.background,
                  color: selectedTheme.foreground,
                  fontFamily: selectedFont.fontFamily ?? selectedTheme.fontFamily,
                  fontWeight: projectorFontWeight,
                }}
              >
                <p className="leading-tight" style={{ fontSize: `${projectorFontSize}%` }}>Sample sermon text</p>
                <p className="mt-1 text-[10px] uppercase tracking-[0.18em]" style={{ color: selectedTheme.accent }}>Scripture reference</p>
              </div>
            </div>
          </div>
        </section>
        </ScrollReveal>
        {settingsError && <p role="alert" className="text-sm text-red-700">{settingsError}</p>}
        <ScrollReveal>
        <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <h2 className="text-sm font-semibold">Connected features</h2>
          <p className="mt-2 text-xs text-slate-500">Review whether Sermon Bridge services are available for your workspace.</p>
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {([
              ["Translation", serviceStatus.providers?.deepl],
              ["Alternate translation", serviceStatus.providers?.googleTranslate],
              ["Live transcription", serviceStatus.providers?.deepgram],
              ["Additional Bible texts", serviceStatus.providers?.bibleApi],
              ["Sermon history", Boolean(serviceStatus.database && !String(serviceStatus.database).includes("unavailable"))],
            ] as const).map(([label, ready]) => (
              <div key={label} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2.5 text-xs">
                <span className="font-medium text-slate-700">{label}</span>
                <span className={ready ? "text-emerald-700" : "text-slate-400"}>{ready ? "Configured" : "Not configured"}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-col gap-3 rounded-lg bg-slate-50 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="font-medium text-slate-700">Live transcription check</span>
              <p className="mt-1 text-[11px] text-slate-500">Tests whether Deepgram can issue the temporary token required for live audio.</p>
              {deepgramTestMessage && (
                <p role="status" aria-live="polite" className={`mt-2 ${deepgramTestState === "ready" ? "text-emerald-700" : "text-red-700"}`}>
                  {deepgramTestMessage}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void testDeepgramConnection()}
              disabled={deepgramTestState === "checking"}
              className="h-9 shrink-0 rounded-lg border border-slate-300 px-3 font-semibold text-slate-700 hover:bg-white disabled:opacity-50"
            >
              {deepgramTestState === "checking" ? "Testing…" : "Test live transcription"}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2.5 text-xs">
            <div>
              <span className="font-medium text-slate-700">Audio storage</span>
              <p className="mt-1 text-[11px] text-slate-500">Availability of saved sermon recordings</p>
            </div>
            <div className="flex items-center gap-3">
              <span role="status" aria-live="polite" className={r2ConnectionClass}>{r2ConnectionLabel}</span>
              <button
                type="button"
                onClick={() => void checkR2Connection()}
                disabled={checkingR2}
                className="font-semibold text-[#395041] underline decoration-[#395041]/40 underline-offset-2 disabled:opacity-50"
              >
                Check again
              </button>
            </div>
          </div>
          {typeof serviceStatus.pendingSync === "number" && serviceStatus.pendingSync > 0 && <p className="mt-3 text-xs text-amber-700">{serviceStatus.pendingSync} offline {serviceStatus.pendingSync === 1 ? "change is" : "changes are"} waiting to synchronize.</p>}
          <p className="mt-3 text-xs leading-5 text-slate-500">Sermon records are saved for later use and remain available when your internet connection is interrupted. Bible text stays on this device.</p>
        </section>
        </ScrollReveal>
        <ScrollReveal className="flex justify-end"><button onClick={save} className="flex h-10 items-center gap-2 rounded-lg bg-[#01897d] px-5 text-xs font-semibold text-white transition hover:brightness-110"><Save className="h-4 w-4" /> {saved ? "Saved" : "Save settings"}</button></ScrollReveal>
      </div>
    </AppShell>
  );
}
