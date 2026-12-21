type ApiBible = {
  id: string;
  abbreviation: string;
  name: string;
};

type ApiBibleBook = {
  id: string;
  name: string;
  nameLong?: string;
};

type ApiBiblePassage = {
  id: string;
  reference: string;
  content: string;
  copyright?: string;
};

type ApiBibleSearchVerse = {
  id: string;
  reference: string;
  text: string;
};

type ApiResponse<T> = {
  data: T;
};

export type RemoteBibleTranslation = {
  id: string;
  name: string;
  abbreviation: "NIV" | "NKJV" | "AMP";
  value: string;
  verse_count: number;
};

export class BibleApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BibleApiError";
  }
}

let bibleListCache: { expiresAt: number; bibles: ApiBible[] } | undefined;
let bibleListRequest: Promise<ApiBible[]> | undefined;
const booksCache = new Map<string, Promise<ApiBibleBook[]>>();

function getConfig() {
  const apiKey = process.env.BIBLE_API_KEY?.trim();
  const baseUrl = process.env.BIBLE_API_BASE_URL?.trim().replace(/\/+$/, "");
  if (!apiKey && !baseUrl) return null;
  if (!apiKey || !baseUrl) {
    throw new BibleApiError("Set both BIBLE_API_KEY and BIBLE_API_BASE_URL to use API.Bible.");
  }

  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new BibleApiError("BIBLE_API_BASE_URL must be a valid HTTPS URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new BibleApiError("BIBLE_API_BASE_URL must be a valid HTTPS URL.");
  }

  return { apiKey, baseUrl };
}

async function requestApiBible<T>(path: string): Promise<T> {
  const config = getConfig();
  if (!config) throw new BibleApiError("API.Bible is not configured.");

  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/v1/${path}`, {
      headers: { "api-key": config.apiKey },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new BibleApiError("API.Bible could not be reached. Check the endpoint and network connection.");
  }

  if (!response.ok) {
    throw new BibleApiError(`API.Bible request failed (HTTP ${response.status}).`);
  }

  try {
    const result = await response.json() as ApiResponse<T>;
    if (result.data === undefined) throw new Error("Missing response data.");
    return result.data;
  } catch {
    throw new BibleApiError("API.Bible returned an invalid response.");
  }
}

async function getApiBibles() {
  if (bibleListCache && bibleListCache.expiresAt > Date.now()) return bibleListCache.bibles;
  if (bibleListRequest) return bibleListRequest;

  bibleListRequest = requestApiBible<ApiBible[]>("bibles?language=eng")
    .then((bibles) => {
      bibleListCache = { bibles, expiresAt: Date.now() + 10 * 60_000 };
      return bibles;
    })
    .finally(() => {
      bibleListRequest = undefined;
    });
  return bibleListRequest;
}

export async function getRemoteBibleTranslations(): Promise<RemoteBibleTranslation[]> {
  if (!getConfig()) return [];
  const bibles = await getApiBibles();
  const translations: RemoteBibleTranslation[] = [];

  for (const bible of bibles) {
    const name = bible.name.toLowerCase();
    let abbreviation: RemoteBibleTranslation["abbreviation"] | undefined;
    if (bible.abbreviation.toUpperCase() === "NIV11" || bible.abbreviation.toUpperCase() === "NIV" || name.startsWith("new international version")) {
      abbreviation = "NIV";
    } else if (bible.abbreviation.toUpperCase() === "NKJV" || name.startsWith("new king james version")) {
      abbreviation = "NKJV";
    } else if (bible.abbreviation.toUpperCase() === "AMP" || name.startsWith("amplified")) {
      abbreviation = "AMP";
    }

    if (abbreviation) {
      translations.push({
        id: bible.id,
        name: bible.name,
        abbreviation,
        value: `api:${bible.id}`,
        verse_count: 0,
      });
    }
  }

  return translations;
}

async function getBibleBooks(bibleId: string) {
  const cached = booksCache.get(bibleId);
  if (cached) return cached;

  const request = requestApiBible<ApiBibleBook[]>(`bibles/${encodeURIComponent(bibleId)}/books`)
    .catch((error: unknown) => {
      booksCache.delete(bibleId);
      throw error;
    });
  booksCache.set(bibleId, request);
  return request;
}

function decodeHtml(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, value: string) => {
    const namedEntities: Record<string, string> = {
      amp: "&",
      lt: "<",
      gt: ">",
      quot: "\"",
      apos: "'",
      nbsp: " ",
    };
    if (value[0] !== "#") return namedEntities[value.toLowerCase()] ?? entity;
    const codePoint = value[1]?.toLowerCase() === "x"
      ? Number.parseInt(value.slice(2), 16)
      : Number.parseInt(value.slice(1), 10);
    return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
      ? String.fromCodePoint(codePoint)
      : entity;
  });
}

function extractVerses(content: string) {
  const markers = [...content.matchAll(/<span\b(?=[^>]*\bdata-number="(\d+)")[^>]*>/gi)];
  return markers.flatMap((marker, index) => {
    const verseNumber = Number(marker[1]);
    const start = marker.index;
    if (!Number.isSafeInteger(verseNumber) || start === undefined) return [];
    const end = markers[index + 1]?.index ?? content.length;
    const verseHtml = content.slice(start, end)
      .replace(/^<span\b[^>]*\bdata-number="\d+"[^>]*>[\s\S]*?<\/span>/i, "");
    const text = decodeHtml(verseHtml.replace(/<[^>]*>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    return text ? [{ verse_number: verseNumber, content: text }] : [];
  });
}

export async function getRemoteBiblePassage(
  bibleId: string,
  bookName: string,
  chapter: number,
  startVerse: number | null,
  endVerse: number | null,
) {
  const books = await getBibleBooks(bibleId);
  const book = books.find((item) =>
    item.name.toLocaleLowerCase() === bookName.toLocaleLowerCase() ||
    item.nameLong?.toLocaleLowerCase() === bookName.toLocaleLowerCase()
  );
  if (!book) throw new BibleApiError(`The API.Bible translation does not include ${bookName}.`);

  const startId = `${book.id}.${chapter}${startVerse ? `.${startVerse}` : ""}`;
  const passageId = startVerse && endVerse && endVerse !== startVerse
    ? `${startId}-${book.id}.${chapter}.${endVerse}`
    : startId;
  const passage = await requestApiBible<ApiBiblePassage>(
    `bibles/${encodeURIComponent(bibleId)}/passages/${encodeURIComponent(passageId)}`,
  );
  const verses = extractVerses(passage.content);
  if (verses.length === 0) throw new BibleApiError("API.Bible returned a passage without readable verses.");
  return { verses, copyright: passage.copyright };
}

export async function searchRemoteBible(bibleId: string, query: string) {
  const result = await requestApiBible<{ verses: ApiBibleSearchVerse[] }>(
    `bibles/${encodeURIComponent(bibleId)}/search?query=${encodeURIComponent(query)}&limit=5`,
  );
  const verses = Array.isArray(result.verses) ? result.verses : [];
  let copyright: string | undefined;

  if (verses[0]) {
    const passage = await requestApiBible<ApiBiblePassage>(
      `bibles/${encodeURIComponent(bibleId)}/passages/${encodeURIComponent(verses[0].id)}`,
    );
    copyright = passage.copyright;
  }

  return {
    verses: verses.map((verse) => ({
      ...verse,
      text: decodeHtml(verse.text.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim(),
    })),
    copyright,
  };
}
