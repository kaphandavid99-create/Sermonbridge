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

  let response: Response;
  try {
    response = await fetch("https://api.deepgram.com/v1/auth/grant", {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("Deepgram temporary-token request failed.", error);
    return NextResponse.json(
      { error: "Live transcription is temporarily unavailable. Please try again." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!response.ok) {
    console.error("Deepgram temporary-token request was rejected.", {
      status: response.status,
      requestId: response.headers.get("dg-request-id"),
    });
    return NextResponse.json(
      { error: "Live transcription is temporarily unavailable. Please try again." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  let result: { access_token?: unknown; expires_in?: unknown };
  try {
    result = await response.json() as typeof result;
  } catch (error) {
    console.error("Deepgram returned an unreadable temporary token response.", error);
    return NextResponse.json(
      { error: "Live transcription is temporarily unavailable." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (
    typeof result.access_token !== "string" ||
    !result.access_token ||
    (result.expires_in !== undefined && typeof result.expires_in !== "number")
  ) {
    console.error("Deepgram returned an invalid temporary token response.");
    return NextResponse.json(
      { error: "Live transcription is temporarily unavailable." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json({
    accessToken: result.access_token,
    expiresIn: typeof result.expires_in === "number" ? result.expires_in : 30,
  }, {
    headers: { "Cache-Control": "no-store" },
  });
}
