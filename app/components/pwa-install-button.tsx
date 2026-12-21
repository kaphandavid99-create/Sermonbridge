"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export function PwaInstallButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;

    const captureInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const clearInstallPrompt = () => setInstallPrompt(null);

    window.addEventListener("beforeinstallprompt", captureInstallPrompt);
    window.addEventListener("appinstalled", clearInstallPrompt);
    return () => {
      window.removeEventListener("beforeinstallprompt", captureInstallPrompt);
      window.removeEventListener("appinstalled", clearInstallPrompt);
    };
  }, []);

  async function installApp() {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
      setInstallPrompt(null);
    } catch (error) {
      console.error("Sermon Bridge could not start app installation.", error);
    }
  }

  if (!installPrompt) return null;

  return (
    <button
      type="button"
      onClick={() => void installApp()}
      className="mx-3 mb-3 flex h-10 w-[calc(100%-24px)] items-center gap-3 rounded-xl border border-[#d6bd86]/25 bg-[#d6bd86]/[0.08] px-3.5 text-left text-[11px] font-semibold text-[#f3edda] transition hover:bg-[#d6bd86]/[0.15]"
    >
      <Download className="h-4 w-4 text-[#dfc78f]" />
      <span>Install Sermon Bridge</span>
    </button>
  );
}
