"use client";

import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle, Phone, QrCode, X } from "lucide-react";

const DEVICE_KEY = "sermonbridge-remote-device";
const HOSTED_REMOTE_ENABLED = process.env.NEXT_PUBLIC_REMOTE_PROVIDER === "ably";

export default function PairPage() {
  const [status, setStatus] = useState("Preparing your connection...");
  const [error, setError] = useState("");
  const startedRef = useRef(false);

  useEffect(() => {
    if (HOSTED_REMOTE_ENABLED && startedRef.current) return;

    let active = true;
    let timer: number | null = null;
    const cleanup = () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
    };

    if (!HOSTED_REMOTE_ENABLED) {
      timer = window.setTimeout(() => {
        setStatus("Open the online Sermon Bridge site to connect your phone.");
        setError("Phone pairing is available only on the online Sermon Bridge site.");
      }, 0);
      return cleanup;
    }

    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("remoteSession");
    const token = params.get("remoteToken");
    if (!sessionId || !token) {
      timer = window.setTimeout(() => {
        setError("This is not a valid Sermon Bridge connection link.");
        setStatus("Connection not ready");
      }, 0);
      return cleanup;
    }

    startedRef.current = true;
    const pair = async () => {
      try {
        setStatus("Connecting this phone...");
        const response = await fetch("/api/remote/pair", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId,
            token,
            deviceName: /iPhone|iPad|iPod/i.test(navigator.userAgent)
              ? "iPhone"
              : /Android/i.test(navigator.userAgent)
                ? "Android phone"
                : "Mobile device",
          }),
        });
        const data = await response.json() as {
          sessionId?: string;
          deviceId?: string;
          deviceKey?: string;
          error?: string;
        };
        if (!response.ok || !data.sessionId || !data.deviceId || !data.deviceKey) {
          throw new Error(data.error ? "This connection link is no longer available." : "We couldn't connect this phone.");
        }

        localStorage.setItem(DEVICE_KEY, JSON.stringify({
          sessionId: data.sessionId,
          deviceId: data.deviceId,
          deviceKey: data.deviceKey,
        }));
        setStatus("Waiting for approval on the PC...");

        const deadline = Date.now() + 10 * 60 * 1000;
        let approvalAttempts = 0;
        const checkStatus = async () => {
          if (!active) return;
          if (Date.now() > deadline) {
            setStatus("Connection expired");
            setError("Please scan a new connection code.");
            return;
          }
          try {
            const statusResponse = await fetch(
              `/api/remote/status?sessionId=${encodeURIComponent(data.sessionId!)}&role=phone&deviceId=${encodeURIComponent(data.deviceId!)}`,
              { headers: { Authorization: `Bearer ${data.deviceKey}` }, cache: "no-store" },
            );
            const statusData = await statusResponse.json() as {
              devices?: Array<{ id: string; status: string }>;
            };
            if (statusResponse.ok && statusData.devices?.find((device) =>
              device.id === data.deviceId && device.status === "connected",
            )) {
              setStatus("Connected");
              window.history.replaceState({}, "", "/");
              window.location.replace("/");
              return;
            }
          } catch {
            setStatus("Waiting for approval...");
          }
          const delay = Math.min(8_000, 1_000 * 2 ** Math.min(approvalAttempts, 3));
          approvalAttempts += 1;
          timer = window.setTimeout(() => void checkStatus(), delay);
        };
        await checkStatus();
      } catch (caught) {
        if (!active) return;
        setStatus("Connection not ready");
        setError(caught instanceof Error
          ? "We couldn't connect this phone. Please try a new code."
          : "We couldn't connect this phone.");
      }
    };
    void pair();

    return cleanup;
  }, []);

  return (
    <main className="grid min-h-screen place-items-center bg-[#f4f2eb] px-4 py-8 text-[#1b2b24]">
      <section className="w-full max-w-[420px] rounded-3xl border border-[#e7e3d8] bg-[#fffefa] p-6 text-center shadow-xl">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#01897d] text-white">
          {error ? <X className="h-7 w-7" /> : status === "Connected" ? <Check className="h-7 w-7" /> : status.includes("approval") ? <Phone className="h-7 w-7" /> : <QrCode className="h-7 w-7" />}
        </div>
        <h1 className="mt-5 text-2xl font-semibold">{error ? "Connection unavailable" : "Sermon Bridge"}</h1>
        <p role="status" className="mt-3 min-h-6 text-sm text-[#657168]">
          {!error && status !== "Connected" && <LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />}
          {error || status}
        </p>
        {error && (
          <button
            type="button"
            onClick={() => window.location.replace("/")}
            className="mt-5 h-11 w-full rounded-xl border border-[#dcd8cc] text-sm font-semibold"
          >
            Return to Sermon Bridge
          </button>
        )}
      </section>
    </main>
  );
}
