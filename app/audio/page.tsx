"use client";

import { useEffect, useState } from "react";
import { Mic2, RefreshCw, Volume2 } from "lucide-react";
import { AppShell } from "../components/app-shell";
import { ScrollReveal } from "../components/scroll-reveal";

export default function AudioPage() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [status, setStatus] = useState("Devices not tested");
  const [level, setLevel] = useState(0);

  async function refreshDevices() {
    try {
      const items = await navigator.mediaDevices.enumerateDevices();
      setDevices(items.filter((item) => item.kind === "audioinput"));
      setStatus("Device list refreshed");
    } catch {
      setStatus("We couldn't access the available microphones.");
    }
  }

  useEffect(() => {
    let active = true;
    navigator.mediaDevices?.enumerateDevices().then((items) => {
      if (active) setDevices(items.filter((item) => item.kind === "audioinput"));
    }).catch(() => {
      if (active) setStatus("We couldn't access the available microphones.");
    });
    return () => { active = false; };
  }, []);

  async function testMicrophone() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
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
      setStatus("Microphone input is active");
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const read = () => {
        analyser.getByteFrequencyData(data);
        setLevel(Math.round(data.reduce((sum, value) => sum + value, 0) / data.length));
        requestAnimationFrame(read);
      };
      read();
    } catch {
      setStatus("Please allow microphone access or choose another connected microphone.");
    }
  }

  return (
    <AppShell>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px] sm:gap-5">
        <ScrollReveal className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <div className="flex items-center justify-between">
            <div><h2 className="text-sm font-semibold">Audio input</h2><p className="mt-1 text-xs text-slate-400">USB microphones and external mixers</p></div>
            <button onClick={refreshDevices} className="flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-3 text-xs font-semibold"><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
          </div>
          <select value={deviceId} onChange={(event) => setDeviceId(event.target.value)} className="mt-5 h-11 w-full rounded-lg border border-slate-200 px-3 text-sm">
            <option value="">Default microphone</option>
            {devices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Microphone"}</option>)}
          </select>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">Noise reduction<select className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"><option>Browser-supported</option><option>Disabled</option></select></label>
            <label className="text-xs font-semibold text-slate-600">Sample rate<select className="mt-2 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"><option>Browser default</option><option>48000 Hz</option></select></label>
          </div>
          <button onClick={testMicrophone} className="mt-5 flex h-10 items-center gap-2 rounded-lg bg-[#01897d] px-4 text-xs font-semibold text-white transition hover:brightness-110"><Mic2 className="h-4 w-4" /> Test microphone</button>
        </ScrollReveal>
        <ScrollReveal className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6" delay={0.08}>
          <div className="flex items-center justify-between"><span className="text-xs font-semibold">Input level</span><Volume2 className="h-4 w-4 text-slate-400" /></div>
          <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.min(100, level)}%` }} /></div>
          <p className="mt-4 text-xs text-slate-500">{status}</p>
        </ScrollReveal>
      </div>
    </AppShell>
  );
}
