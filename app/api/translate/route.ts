import { NextRequest, NextResponse } from "next/server";

function repairProviderEncoding(text: string) {
  return text
    .replace(/Ã©/g, "é")
    .replace(/Ã¨/g, "è")
    .replace(/Ãª/g, "ê")
    .replace(/Ã«/g, "ë")
    .replace(/Ã¢/g, "â")
    .replace(/Ã®/g, "î")
    .replace(/Ã¯/g, "ï")
    .replace(/Ã´/g, "ô")
    .replace(/Ã¹/g, "ù")
    .replace(/Ã»/g, "û")
    .replace(/Ã¼/g, "ü")
    .replace(/Ã§/g, "ç")
    .replace(/Ã€/g, "À")
    .replace(/Ã‰/g, "É")
    .replace(/Ã‡/g, "Ç")
    .replace(/Â/g, "")
    .replace(/â€™/g, "’")
    .replace(/â€˜/g, "‘")
    .replace(/â€œ/g, "“")
    .replace(/â€\u009d/g, "”");
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (
    typeof body.text !== "string" ||
    !body.text.trim() ||
    body.text.length > 10_000 ||
    (body.sourceLanguage !== "en" && body.sourceLanguage !== "fr") ||
    (body.targetLanguage !== "en" && body.targetLanguage !== "fr") ||
    (body.provider !== undefined && body.provider !== "deepl" && body.provider !== "google")
  ) {
    return NextResponse.json({ error: "Text and valid source and target languages are required." }, { status: 400 });
  }
  if (body.sourceLanguage === body.targetLanguage) {
    return NextResponse.json({ translatedText: body.text.trim(), provider: "identity" });
  }

  let provider = body.provider ?? "deepl";
  const googleKey = process.env.GOOGLE_TRANSLATE_API_KEY;
  const deepLKey = process.env.DEEPL_API_KEY;

  // If the preferred provider is not configured, use the other configured
  // French/English provider instead of failing the live transcription flow.
  if (provider === "google" && !googleKey && deepLKey) provider = "deepl";
  if (provider === "deepl" && !deepLKey && googleKey) provider = "google";

  if (provider === "google") {
    if (!googleKey) {
      return NextResponse.json(
        { error: "Google Cloud Translation is not configured. Add GOOGLE_TRANSLATE_API_KEY or choose DeepL.", configured: false },
        { status: 503 },
      );
    }

    const response = await fetch("https://translation.googleapis.com/language/translate/v2", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": googleKey,
      },
      body: JSON.stringify({
        q: body.text.trim(),
        source: body.sourceLanguage,
        target: body.targetLanguage,
        format: "text",
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      return NextResponse.json({ error: `Google Cloud Translation failed with status ${response.status}.`, configured: true }, { status: 502 });
    }
    const result = await response.json() as { data?: { translations?: Array<{ translatedText?: string }> } };
    let translatedText = result.data?.translations?.[0]?.translatedText;
    if (!translatedText) {
      return NextResponse.json({ error: "Google Cloud Translation returned an empty translation." }, { status: 502 });
    }
    translatedText = translatedText
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&#x27;/gi, "'")
      .replace(/&#x2F;/gi, "/");
    return NextResponse.json({ translatedText: repairProviderEncoding(translatedText), provider: "Google Cloud Translation" });
  }

  if (!deepLKey) {
    return NextResponse.json(
      { error: "DeepL is not configured. Add DEEPL_API_KEY or choose Google Cloud Translation.", configured: false },
      { status: 503 },
    );
  }

  const endpoint = deepLKey.endsWith(":fx")
    ? "https://api-free.deepl.com/v2/translate"
    : "https://api.deepl.com/v2/translate";
  let response: Response | null = null;
  let lastError = "DeepL translation failed.";
  const richPayload: Record<string, unknown> = {
    text: [body.text.trim()],
    source_lang: (body.sourceLanguage as string).toUpperCase(),
    target_lang: (body.targetLanguage as string).toUpperCase(),
    preserve_formatting: true,
    split_sentences: "nonewlines",
    model_type: "prefer_quality_optimized",
  };
  if (typeof body.context === "string" && body.context.trim()) {
    richPayload.context = body.context.trim().slice(-1200);
  }

  const payloadAttempts: Array<Record<string, unknown>> = [
    richPayload,
    {
      text: [body.text.trim()],
      source_lang: (body.sourceLanguage as string).toUpperCase(),
      target_lang: (body.targetLanguage as string).toUpperCase(),
      preserve_formatting: true,
    },
  ];
  for (const payload of payloadAttempts) {
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `DeepL-Auth-Key ${deepLKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) break;
      lastError = `DeepL translation failed with status ${response.status}.`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : "DeepL translation timed out.";
    }
  }
  if (!response?.ok) {
    return NextResponse.json(
      { error: lastError, configured: true },
      { status: 502 },
    );
  }
  const result = await response.json() as { translations?: Array<{ text?: string }> };
  const translatedText = result.translations?.[0]?.text;
  if (!translatedText) {
    return NextResponse.json({ error: "DeepL returned an empty translation." }, { status: 502 });
  }
  return NextResponse.json({ translatedText: repairProviderEncoding(translatedText), provider: "DeepL" });
}
