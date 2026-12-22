"use client";

import Image from "next/image";
import { Film } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

type MediaItem = {
  id: string;
  filename: string;
  content_type: string;
  kind: "image" | "video";
  byte_size: number;
  created_at: string;
};

const directUploadThresholdBytes = 4 * 1024 * 1024;

function getErrorMessage(body: unknown, fallback: string) {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return fallback;
}

async function readJsonBody(response: Response, fallback: string): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    if (!response.ok) throw new Error(`${fallback} (HTTP ${response.status}).`);
    throw new Error("The server returned an invalid response.");
  }
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function VideoPreview({ item }: { item: MediaItem }) {
  const [frameReady, setFrameReady] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <>
      {!failed && (
        <video
          src={`/api/media/${item.id}/file`}
          aria-label={item.filename}
          preload="metadata"
          controls
          muted
          playsInline
          onLoadedData={() => setFrameReady(true)}
          onError={() => setFailed(true)}
          className="h-full w-full bg-black object-contain"
        />
      )}
      {(!frameReady || failed) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-100 text-slate-500">
          <Film className="h-8 w-8" aria-hidden="true" />
          <p className="mt-1 text-xs font-semibold">{failed ? "Preview unavailable" : "Loading preview…"}</p>
        </div>
      )}
    </>
  );
}

export function MediaLibrary() {
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [repeatModes, setRepeatModes] = useState<Record<string, "once" | "continuous">>({});

  const fetchMedia = useCallback(async () => {
    const response = await fetch("/api/media", { cache: "no-store" });
    const body = await readJsonBody(response, "Could not load the media library.");
    if (!response.ok) throw new Error(getErrorMessage(body, "Could not load the media library."));
    if (!body || typeof body !== "object" || !("media" in body) || !Array.isArray(body.media)) {
      throw new Error("The media library response was invalid.");
    }
    return body.media as MediaItem[];
  }, []);

  const refreshMedia = useCallback(async () => {
    setMedia(await fetchMedia());
  }, [fetchMedia]);

  useEffect(() => {
    let active = true;
    void fetchMedia().then((items) => {
      if (active) setMedia(items);
    }).catch((loadError: unknown) => {
      console.error("Could not load the platform media library.", loadError);
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load media.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [fetchMedia]);

  async function uploadMedia() {
    if (!selectedFile) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (selectedFile.size <= directUploadThresholdBytes) {
        const formData = new FormData();
        formData.set("file", selectedFile);
        const response = await fetch("/api/media", { method: "POST", body: formData });
        const body = await readJsonBody(response, "The media upload failed.");
        if (!response.ok) throw new Error(getErrorMessage(body, "The media upload failed."));
      } else {
        const initResponse = await fetch("/api/media/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: selectedFile.name,
            contentType: selectedFile.type,
            byteSize: selectedFile.size,
          }),
        });
        const initBody = await readJsonBody(initResponse, "Could not prepare the media upload.");
        if (!initResponse.ok) {
          throw new Error(getErrorMessage(initBody, "Could not prepare the media upload."));
        }
        if (
          !initBody ||
          typeof initBody !== "object" ||
          !("id" in initBody) ||
          typeof initBody.id !== "string" ||
          !("uploadUrl" in initBody) ||
          typeof initBody.uploadUrl !== "string"
        ) {
          throw new Error("The server returned an invalid upload link.");
        }

        let uploadResponse: Response;
        try {
          uploadResponse = await fetch(initBody.uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": selectedFile.type },
            body: selectedFile,
          });
        } catch {
          throw new Error("Could not upload directly to R2. Check that the bucket CORS policy allows PUT requests from this app.");
        }
        if (!uploadResponse.ok) {
          const detail = (await uploadResponse.text()).slice(0, 200);
          throw new Error(`Cloudflare R2 rejected the upload (HTTP ${uploadResponse.status}). ${detail}`);
        }

        const completeResponse = await fetch(`/api/media/${encodeURIComponent(initBody.id)}/complete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: selectedFile.name,
            contentType: selectedFile.type,
            byteSize: selectedFile.size,
          }),
        });
        const completeBody = await readJsonBody(completeResponse, "Could not add the upload to the media library.");
        if (!completeResponse.ok) {
          throw new Error(getErrorMessage(completeBody, "Could not add the upload to the media library."));
        }
      }
      await refreshMedia();
      setSelectedFile(null);
      setNotice("Media uploaded. It is now available to project.");
    } catch (uploadError) {
      console.error("Could not upload platform media.", uploadError);
      setError(uploadError instanceof Error ? uploadError.message : "The media upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteMedia(item: MediaItem) {
    if (!window.confirm(`Delete ${item.filename} from the media library?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/media", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      const body = await readJsonBody(response, "Could not delete the media item.");
      if (!response.ok) throw new Error(getErrorMessage(body, "Could not delete the media item."));
      await refreshMedia();
      window.dispatchEvent(new Event("sermonbridge-branding-updated"));
      setNotice("Media item deleted.");
    } catch (deleteError) {
      console.error("Could not delete platform media.", deleteError);
      setError(deleteError instanceof Error ? deleteError.message : "Could not delete the media item.");
    } finally {
      setBusy(false);
    }
  }

  function projectMedia(item: MediaItem) {
    const channel = new BroadcastChannel("sermonbridge-projector");
    channel.postMessage({ type: "media", payload: item.id });
    if (item.kind === "video") {
      channel.postMessage({ type: "media-repeat", payload: repeatModes[item.id] ?? "once" });
    }
    channel.close();
    setNotice(`Sent ${item.filename} to the projector.`);
  }

  function clearProjection() {
    const channel = new BroadcastChannel("sermonbridge-projector");
    channel.postMessage({ type: "clear-media" });
    channel.close();
    setNotice("Media projection cleared.");
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <section className="relative isolate flex flex-col gap-4 overflow-hidden rounded-2xl bg-[#17352b] p-5 text-white shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <Image
          src="/sermon-worship-hero.jpg"
          alt=""
          fill
          loading="eager"
          sizes="(max-width: 640px) 100vw, 1152px"
          className="object-cover object-center"
        />
        <div aria-hidden="true" className="absolute inset-0 z-10 bg-gradient-to-r from-[#10251e]/95 via-[#10251e]/85 to-[#10251e]/60" />
        <div className="relative z-20">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#d6bd86]">Platform media</p>
          <h2 className="mt-2 text-2xl font-semibold">Media Library</h2>
          <p className="mt-1 text-sm text-white">Upload images and videos, then send them to the projector.</p>
        </div>
        <button type="button" onClick={clearProjection} className="relative z-20 min-h-10 rounded-lg border border-[#ffffff]/60 bg-[#ffffff]/10 px-4 text-xs font-semibold text-white transition hover:bg-[#ffffff]/20">
          Clear projector
        </button>
      </section>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</p>}

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h3 className="text-sm font-semibold text-slate-900">Upload media</h3>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          JPEG, PNG, WebP, GIF, MP4, WebM, or MOV. Maximum file size: 250 MB.
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
            onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
            className="min-w-0 flex-1 text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold"
          />
          <button
            type="button"
            disabled={!selectedFile || busy}
            onClick={() => void uploadMedia()}
            className="min-h-10 rounded-lg bg-[#17352b] px-4 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy ? "Working…" : "Upload"}
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Library</h3>
            <p className="mt-1 text-xs text-slate-500">Media can be managed by anyone using this platform.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{media.length} items</span>
        </div>
        {loading ? (
          <p className="mt-5 text-sm text-slate-500">Loading media…</p>
        ) : media.length === 0 ? (
          <p className="mt-5 rounded-lg bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">No images or videos uploaded yet.</p>
        ) : (
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {media.map((item) => (
              <li key={item.id} className="overflow-hidden rounded-xl border border-slate-200">
                <div className="relative flex aspect-video items-center justify-center bg-slate-100">
                  {item.kind === "image" ? (
                    <Image
                      src={`/api/media/${item.id}/file`}
                      alt={item.filename}
                      fill
                      unoptimized
                      sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 33vw"
                      className="object-contain"
                    />
                  ) : (
                    <VideoPreview item={item} />
                  )}
                </div>
                <div className="p-3">
                  <p className="truncate text-sm font-medium text-slate-800">{item.filename}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {item.kind} · {formatBytes(item.byte_size)} · {new Date(item.created_at).toLocaleDateString()}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" disabled={busy} onClick={() => projectMedia(item)} className="min-h-9 flex-1 rounded-lg bg-[#17352b] px-3 text-xs font-semibold text-white disabled:opacity-50">
                      Project
                    </button>
                    <button type="button" disabled={busy} onClick={() => void deleteMedia(item)} className="min-h-9 rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-700 disabled:opacity-50">
                      Delete
                    </button>
                  </div>
                  {item.kind === "video" && (
                    <label className="mt-3 flex items-center gap-2 text-xs text-slate-600">
                      <span>Video repeat</span>
                      <select
                        value={repeatModes[item.id] ?? "once"}
                        onChange={(event) => setRepeatModes((current) => ({
                          ...current,
                          [item.id]: event.target.value as "once" | "continuous",
                        }))}
                        className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2"
                      >
                        <option value="once">Repeat once</option>
                        <option value="continuous">Continuous</option>
                      </select>
                    </label>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
