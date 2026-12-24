import { RemoteHttpError, readBearer } from "@/lib/remote-cloud";

export function remoteJsonError(error: unknown) {
  if (error instanceof RemoteHttpError) {
    const friendlyMessage = error.status === 401
      ? "Your connection session has expired. Please pair again."
      : error.status === 429
        ? "Please wait a moment before trying again."
        : "We couldn't complete this action. Please try again.";
    return Response.json({ error: friendlyMessage }, { status: error.status, headers: { "Cache-Control": "no-store" } });
  }
  console.error("Remote control request failed.", error);
  return Response.json(
    { error: "Remote control service is temporarily unavailable." },
    { status: 500, headers: { "Cache-Control": "no-store" } },
  );
}

export async function readRemoteJson(request: Request) {
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 32_768) throw new RemoteHttpError("Request body is too large.", 413);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > 32_768) {
    throw new RemoteHttpError("Request body is too large.", 413);
  }
  try {
    return raw ? JSON.parse(raw) as Record<string, unknown> : {};
  } catch {
    throw new RemoteHttpError("Please check the information and try again.", 400);
  }
}

export function getRemoteCredential(request: Request) {
  const credential = readBearer(request);
  if (!credential) throw new RemoteHttpError("Remote authorization is required.", 401);
  return credential;
}

export function getRemoteSourceIp(request: Request) {
  return request.headers.get("x-real-ip") ||
    request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
    "unknown";
}

export function requiredString(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) {
    throw new RemoteHttpError(`${field} is required.`, 400);
  }
  return value.trim();
}
