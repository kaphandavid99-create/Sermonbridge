"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { signIn, signOut } from "next-auth/react";

type Overview = {
  sessionCount: number;
  storage: { configured: boolean; reachable: boolean };
  providers: { translation: boolean; speechRecognition: boolean; cloudDatabase: boolean };
};

type AdminDashboardProps = { configured: boolean; authorized: boolean };

function getErrorMessage(body: unknown, fallback: string) {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return fallback;
}

export function AdminDashboard({ configured, authorized }: AdminDashboardProps) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [selectedLogo, setSelectedLogo] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const fetchDashboard = useCallback(async () => {
    const [overviewResponse, brandingResponse] = await Promise.all([
      fetch("/api/admin/overview", { cache: "no-store" }),
      fetch("/api/branding", { cache: "no-store" }),
    ]);
    const [overviewBody, brandingBody] = await Promise.all([
      overviewResponse.json(),
      brandingResponse.json(),
    ]);
    if (!overviewResponse.ok) throw new Error(getErrorMessage(overviewBody, "Could not load platform status."));
    if (!brandingResponse.ok) throw new Error(getErrorMessage(brandingBody, "Could not load platform branding."));
    return {
      overview: overviewBody as Overview,
      logoUrl: typeof brandingBody.logoUrl === "string" ? brandingBody.logoUrl : null,
    };
  }, []);

  const applyDashboard = useCallback((data: Awaited<ReturnType<typeof fetchDashboard>>) => {
    setOverview(data.overview);
    setLogoUrl(data.logoUrl);
  }, []);

  const loadDashboard = useCallback(async () => {
    applyDashboard(await fetchDashboard());
  }, [applyDashboard, fetchDashboard]);

  useEffect(() => {
    if (!configured || !authorized) return;
    let active = true;
    void fetchDashboard().then((data) => {
      if (active) applyDashboard(data);
    }).catch((loadError: unknown) => {
      console.error("Could not load the super-admin dashboard.", loadError);
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load the dashboard.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [applyDashboard, authorized, configured, fetchDashboard]);

  async function uploadLogo(file: File) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      const uploadResponse = await fetch("/api/media", { method: "POST", body: formData });
      const uploadBody: unknown = await uploadResponse.json();
      if (!uploadResponse.ok) throw new Error(getErrorMessage(uploadBody, "Upload failed."));

      const uploadResult = uploadBody as { id?: unknown };
      if (typeof uploadResult.id !== "string") throw new Error("The image uploaded, but its media id was missing.");
      const logoResponse = await fetch("/api/admin/logo", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logoId: uploadResult.id }),
      });
      const logoBody: unknown = await logoResponse.json();
      if (!logoResponse.ok) throw new Error(getErrorMessage(logoBody, "The image uploaded, but the logo could not be activated."));

      await loadDashboard();
      window.dispatchEvent(new Event("sermonbridge-branding-updated"));
      setNotice("Platform logo updated.");
      setSelectedLogo(null);
    } catch (uploadError) {
      console.error("Could not update the platform logo.", uploadError);
      setError(uploadError instanceof Error ? uploadError.message : "The upload could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  if (!configured) {
    return (
      <section className="mx-auto max-w-3xl rounded-2xl border border-amber-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-700">One-time setup</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-900">Connect Google sign-in</h2>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          The admin dashboard stays locked until Google OAuth is configured on the server. Add
          {" "}AUTH_URL, AUTH_SECRET, AUTH_GOOGLE_ID, and AUTH_GOOGLE_SECRET to your local environment.
          Setup instructions are in the project README.
        </p>
      </section>
    );
  }

  if (!authorized) {
    return (
      <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-9">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#92774a]">Restricted area</p>
        <h2 className="mt-2 text-2xl font-semibold text-slate-900">Super Admin</h2>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-slate-600">
          Sign in with the verified Google account kaphandavid99@gmail.com to manage this platform.
        </p>
        <button
          type="button"
          onClick={() => void signIn("google", { callbackUrl: "/admin" })}
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#17352b] px-5 text-sm font-semibold text-white transition hover:bg-[#244b3d]"
        >
          Continue with Google
        </button>
      </section>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <section className="flex flex-col gap-4 rounded-2xl bg-[#17352b] p-5 text-white shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#d6bd86]">Platform control</p>
          <h2 className="mt-2 text-2xl font-semibold">Super Admin</h2>
          <p className="mt-1 text-sm text-white/70">Monitor platform services and configure platform branding.</p>
        </div>
        <button
          type="button"
          onClick={() => void signOut({ callbackUrl: "/admin" })}
          className="min-h-10 rounded-lg border border-white/20 px-4 text-xs font-semibold text-white transition hover:bg-white/10"
        >
          Sign out
        </button>
      </section>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>}

      <section className="grid gap-3 sm:grid-cols-2">
        {[
          { label: "Local sermon sessions", value: overview?.sessionCount ?? "—" },
          { label: "R2 storage", value: loading ? "Checking" : overview?.storage.reachable ? "Connected" : "Unavailable" },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">{stat.label}</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{stat.value}</p>
          </div>
        ))}
      </section>

      {overview && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h3 className="text-sm font-semibold text-slate-900">Connected services</h3>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {[
              ["Translation", overview.providers.translation],
              ["Speech recognition", overview.providers.speechRecognition],
              ["Cloud database", overview.providers.cloudDatabase],
              ["R2 media storage", overview.storage.reachable],
            ].map(([label, connected]) => (
              <span
                key={String(label)}
                className={`rounded-full px-3 py-1.5 ${connected ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-500"}`}
              >
                {label}: {connected ? "Connected" : "Not connected"}
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h3 className="text-sm font-semibold text-slate-900">Platform logo</h3>
          <p className="mt-1 text-xs leading-5 text-slate-500">Upload a PNG, JPEG, WebP, or GIF logo for the navigation sidebar.</p>
          {logoUrl && (
            <div className="mt-4 flex h-24 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-3">
              <Image src={logoUrl} alt="Current Sermon Bridge logo" width={256} height={96} unoptimized className="h-full max-w-full object-contain" />
            </div>
          )}
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(event) => setSelectedLogo(event.target.files?.[0] ?? null)}
              className="min-w-0 flex-1 text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold"
            />
            <button
              type="button"
              disabled={!selectedLogo || busy}
              onClick={() => selectedLogo && void uploadLogo(selectedLogo)}
              className="min-h-10 rounded-lg bg-[#17352b] px-4 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              Upload logo
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
