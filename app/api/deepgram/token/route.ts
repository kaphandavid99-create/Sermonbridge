import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const isTauriOrigin = origin === "tauri://localhost" || origin === "http://tauri.localhost";
  if (!origin || (origin !== request.nextUrl.origin && !isTauriOrigin)) {
    return NextResponse.json({ error: "Token requests must come from this application." }, { status: 403 });
  }

  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Live transcription is not available." }, { status: 503 });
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
    await response.text();
    return NextResponse.json(
      { error: "Live transcription is temporarily unavailable. Please try again." },
      { status: 502 },
    );
  }
  const result = await response.json() as { access_token?: string; expires_in?: number };
  if (!result.access_token || typeof result.expires_in !== "number") {
    return NextResponse.json({ error: "Live transcription is temporarily unavailable." }, { status: 502 });
  }
  return NextResponse.json({ accessToken: result.access_token, expiresIn: result.expires_in }, {
    headers: { "Cache-Control": "no-store" },
  });
}
