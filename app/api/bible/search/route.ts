import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import {
  BibleApiError,
  getRemoteBiblePassage,
  getRemoteBibleTranslations,
  searchRemoteBible,
} from "@/lib/api-bible";
import { matchBibleQuotations, parseScriptureReferences } from "@/lib/scripture";

export async function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("q") ?? "").trim();
  const includeQuotations = request.nextUrl.searchParams.get("includeQuotations") !== "false";
  if (!query) return NextResponse.json({ matches: [], references: [], quotations: [] });

  const db = getDatabase();
  const references = parseScriptureReferences(query);
  const requestedVersion = request.nextUrl.searchParams.get("version");
  if (requestedVersion?.startsWith("api:")) {
    try {
      const translations = await getRemoteBibleTranslations();
      const translation = translations.find((item) => item.value === requestedVersion);
      if (!translation) {
        return NextResponse.json({ error: "The requested API.Bible translation is not available." }, { status: 404 });
      }

      if (references.length > 0) {
        if (references.length > 5) {
          return NextResponse.json({ error: "Search up to five passage references at a time." }, { status: 400 });
        }
        const passages = await Promise.all(references.map(async (reference) => ({
          reference,
          translation: translation.abbreviation,
          source: "api.bible",
          ...await getRemoteBiblePassage(
            translation.id,
            reference.book,
            reference.chapter,
            reference.startVerse,
            reference.endVerse,
          ),
        })));
        return NextResponse.json({ matches: passages, references, quotations: [] });
      }

      const result = await searchRemoteBible(translation.id, query);
      if (!includeQuotations) {
        return NextResponse.json({ matches: [], references: [], quotations: [] });
      }
      return NextResponse.json({
        matches: [],
        references: [],
        quotations: result.verses.map((verse) => ({
          reference: { normalized: verse.reference },
          translation: translation.abbreviation,
          source: "api.bible",
          verseNumber: Number(verse.id.split(".").pop()) || 0,
          content: verse.text,
          copyright: result.copyright,
        })),
      });
    } catch (error) {
      if (error instanceof BibleApiError) {
        return NextResponse.json({ error: error.message }, { status: 502 });
      }
      throw error;
    }
  }

  const fallbackVersion = db.prepare("SELECT abbreviation FROM bible_translations WHERE abbreviation = 'WEB'").get() as { abbreviation: string } | undefined;
  const defaultVersion = requestedVersion ?? fallbackVersion?.abbreviation ?? (
    db.prepare("SELECT abbreviation FROM bible_translations ORDER BY id LIMIT 1").get() as { abbreviation: string } | undefined
  )?.abbreviation;
  if (requestedVersion && !db.prepare("SELECT 1 FROM bible_translations WHERE abbreviation = ?").get(requestedVersion)) {
    return NextResponse.json({ error: `Bible translation '${requestedVersion}' is not installed.` }, { status: 404 });
  }
  const quotations = includeQuotations && references.length === 0
    ? matchBibleQuotations(query, defaultVersion)
    : [];
  const results = references.map((reference) => {
    const book = db.prepare("SELECT id FROM bible_books WHERE english_name = ?").get(reference.book) as { id: number } | undefined;
    if (!book) return null;
    const rows = db.prepare(`
      SELECT v.verse_number, vt.content
      FROM bible_chapters c
      JOIN bible_verses v ON v.chapter_id = c.id
      JOIN bible_verse_texts vt ON vt.verse_id = v.id
      JOIN bible_translations t ON t.id = vt.translation_id
      WHERE c.book_id = ? AND c.chapter_number = ? AND t.abbreviation = ?
        AND v.verse_number >= COALESCE(?, v.verse_number)
        AND v.verse_number <= COALESCE(?, v.verse_number)
      ORDER BY v.verse_number
    `).all(book.id, reference.chapter, defaultVersion, reference.startVerse, reference.endVerse) as Array<{ verse_number: number; content: string }>;
    return { reference, translation: defaultVersion, source: "local", verses: rows };
  }).filter(Boolean);

  return NextResponse.json({ matches: results, references, quotations });
}
