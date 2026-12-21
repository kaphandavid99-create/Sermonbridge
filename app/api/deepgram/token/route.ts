import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const isTauriOrigin = origin === "tauri://localhost" || origin === "http://tauri.localhost";
  if (!origin || (origin !== request.nextUrl.origin && !isTauriOrigin)) {
    return NextResponse.json({ error: "Token requests must come from this application." }, { status: 403 });
  }

  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Deepgram is not configured. Add DEEPGRAM_API_KEY in the server environment." }, { status: 503 });
  }

  const response = await fetch("https://api.deepgram.com/v1/auth/grant", {
    method: "POST",
    headers: {
      Authorization: `Token ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: "{}",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const responseBody = await response.text();
    let providerMessage: string | undefined;
    try {
      const parsed: unknown = JSON.parse(responseBody);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const payload = parsed as Record<string, unknown>;
        const error = payload.error && typeof payload.error === "object" && !Array.isArray(payload.error)
          ? payload.error as Record<string, unknown>
          : payload;
        const message = error.message ?? error.details ?? error.err_msg;
        if (typeof message === "string") providerMessage = message;
        else if (typeof payload.error === "string") providerMessage = payload.error;
      }
    } catch {
      // Fall back to the HTTP status when Deepgram does not return JSON.
    }
    const detail = providerMessage ? `: ${providerMessage}` : ".";
    return NextResponse.json(
      { error: `Deepgram token request failed with status ${response.status}${detail}` },
      { status: 502 },
    );
  }
  const result = await response.json() as { access_token?: string; expires_in?: number };
  if (!result.access_token || typeof result.expires_in !== "number") {
    return NextResponse.json({ error: "Deepgram returned an invalid temporary token." }, { status: 502 });
  }
  return NextResponse.json({ accessToken: result.access_token, expiresIn: result.expires_in }, {
    headers: { "Cache-Control": "no-store" },
  });
}
