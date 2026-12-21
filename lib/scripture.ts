import { getDatabase } from "./database";

export type ScriptureMatch = {
  book: string;
  frenchBook: string;
  chapter: number;
  startVerse: number | null;
  endVerse: number | null;
  normalized: string;
  confidence: number;
};

export type QuotationMatch = {
  reference: ScriptureMatch;
  translation: string;
  verseNumber: number;
  content: string;
  confidence: number;
};

const quotationStopWords = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "but", "by", "for", "from",
  "he", "her", "his", "i", "in", "is", "it", "its", "of", "on", "or", "our",
  "so", "that", "the", "their", "them", "they", "this", "to", "was", "we", "were",
  "who", "with", "you", "your", "au", "aux", "ce", "ces", "dans", "de", "des",
  "du", "elle", "en", "et", "il", "la", "le", "les", "leur", "lui", "mais",
  "ne", "nous", "ou", "par", "pas", "pour", "que", "qui", "sa", "se", "son",
  "sur", "un", "une", "vous",
]);

function quotationTokens(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .match(/[\p{L}\p{N}]+/gu)
    ?.filter((token) => token.length > 2 && !quotationStopWords.has(token)) ?? [];
}

export function matchBibleQuotations(text: string, version?: string, limit = 5): QuotationMatch[] {
  const tokens = [...new Set(quotationTokens(text))];
  if (tokens.length < 4) return [];

  const db = getDatabase();
  const safeQuery = tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(" OR ");
  const candidates = db.prepare(`
    SELECT s.verse_id, s.content, t.abbreviation, b.id AS book_id, b.english_name, b.french_name,
      c.chapter_number, v.verse_number
    FROM bible_verse_search s
    JOIN bible_verse_texts vt ON vt.id = s.rowid
    JOIN bible_translations t ON t.id = vt.translation_id
    JOIN bible_verses v ON v.id = vt.verse_id
    JOIN bible_chapters c ON c.id = v.chapter_id
    JOIN bible_books b ON b.id = c.book_id
    WHERE bible_verse_search MATCH ?
      AND (? IS NULL OR t.abbreviation = ?)
    ORDER BY bm25(bible_verse_search)
    LIMIT 30
  `).all(safeQuery, version ?? null, version ?? null) as Array<{
    verse_id: number; content: string; abbreviation: string; book_id: number;
    english_name: string; french_name: string; chapter_number: number; verse_number: number;
  }>;

  return candidates.map((candidate) => {
    const verseTokens = new Set(quotationTokens(candidate.content));
    const overlap = tokens.filter((token) => verseTokens.has(token)).length;
    const queryCoverage = overlap / tokens.length;
    const verseCoverage = overlap / Math.max(verseTokens.size, 1);
    const confidence = Math.round((queryCoverage * 0.82 + verseCoverage * 0.18) * 100) / 100;
    return {
      reference: {
        book: candidate.english_name,
        frenchBook: candidate.french_name,
        chapter: candidate.chapter_number,
        startVerse: candidate.verse_number,
        endVerse: candidate.verse_number,
        normalized: `${candidate.english_name} ${candidate.chapter_number}:${candidate.verse_number}`,
        confidence,
      },
      translation: candidate.abbreviation,
      verseNumber: candidate.verse_number,
      content: candidate.content,
      confidence,
    };
  })
    .filter((match) => match.confidence >= 0.45)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, limit);
}

const numberWords: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, twentyone: 21, twentytwo: 22, twentythree: 23,
  twentyfour: 24, twentyfive: 25, twentysix: 26, twentyseven: 27, twentyeight: 28,
  twentynine: 29, thirty: 30, thirtyone: 31, un: 1, deux: 2, trois: 3, quatre: 4,
  cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13,
  quatorze: 14, quinze: 15, seize: 16, dixsept: 17, dixhuit: 18, dixneuf: 19,
  vingt: 20, vingtetun: 21, vingtetune: 21, vingtdeux: 22, vingttrois: 23,
  vingtquatre: 24, vingtcinq: 25, vingtsix: 26, vingtsept: 27, vingthuit: 28,
  vingtneuf: 29, trente: 30, trenteetun: 31,
};

function normalizeNumber(value: string) {
  const cleaned = value.toLowerCase().replace(/[-\s]/g, "");
  return numberWords[cleaned] ?? Number(cleaned) ?? null;
}

const spokenNumberPattern = "(?:[0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|thirty(?:[- ]one)?|un|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|dix[- ]sept|dix[- ]huit|dix[- ]neuf|vingt(?: et (?:un|une|deux|trois|quatre|cinq|six|sept|huit|neuf))?|trente(?: et un)?)";

export function parseScriptureReferences(text: string): ScriptureMatch[] {
  const db = getDatabase();
  const aliases = db.prepare("SELECT a.language, a.alias, b.english_name, b.french_name FROM bible_aliases a JOIN bible_books b ON b.id = a.book_id").all() as Array<{
    language: string; alias: string; english_name: string; french_name: string;
  }>;

  const matches: Array<{ match: ScriptureMatch; position: number }> = [];
  const normalizedText = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  for (const alias of aliases) {
    const aliasNormalized = alias.alias.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    let searchFrom = 0;
    let aliasIndex = normalizedText.indexOf(aliasNormalized, searchFrom);
    while (aliasIndex >= 0) {
      const remainder = normalizedText.slice(aliasIndex + aliasNormalized.length, aliasIndex + aliasNormalized.length + 48);
      const chapterMatch = remainder.match(new RegExp(`^\\s*(?:(?:chapter|chapitre|ch)\\s*)?(${spokenNumberPattern})\\b`, "i"));
      if (!chapterMatch) {
        searchFrom = aliasIndex + aliasNormalized.length;
        aliasIndex = normalizedText.indexOf(aliasNormalized, searchFrom);
        continue;
      }
      const chapter = normalizeNumber(chapterMatch[1]);
      if (!chapter) {
        searchFrom = aliasIndex + aliasNormalized.length;
        aliasIndex = normalizedText.indexOf(aliasNormalized, searchFrom);
        continue;
      }
      const remainderAfterChapter = remainder.slice(chapterMatch[0].length);
      const verseMatch = remainderAfterChapter.match(new RegExp(`(?:[:.]\\s*|(?:verse|verset)s?\\s*)(${spokenNumberPattern})\\b`, "i"));
      const startVerse = verseMatch ? normalizeNumber(verseMatch[1]) : null;
      const rangeMatch = startVerse ? remainderAfterChapter.match(new RegExp(`${verseMatch![1]}\\s*(?:-|to|a)\\s*(${spokenNumberPattern})`, "i")) : null;
      const endVerse = rangeMatch ? normalizeNumber(rangeMatch[1]) : startVerse;
      const normalized = `${alias.english_name} ${chapter}${startVerse ? `:${startVerse}${endVerse && endVerse !== startVerse ? `-${endVerse}` : ""}` : ""}`;
      matches.push({
        match: {
          book: alias.english_name,
          frenchBook: alias.french_name,
          chapter,
          startVerse,
          endVerse,
          normalized,
          confidence: 0.92,
        },
        position: aliasIndex,
      });
      searchFrom = aliasIndex + aliasNormalized.length;
      aliasIndex = normalizedText.indexOf(aliasNormalized, searchFrom);
    }
  }

  const unique = new Map<string, { match: ScriptureMatch; position: number }>();
  for (const entry of matches) {
    const key = entry.match.normalized.toLowerCase();
    const existing = unique.get(key);
    if (!existing || entry.position < existing.position) unique.set(key, entry);
  }
  return [...unique.values()]
    .sort((left, right) => left.position - right.position)
    .map(({ match }) => match);
}
