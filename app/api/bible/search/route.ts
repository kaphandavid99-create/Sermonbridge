import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import {
  BibleApiError,
  getRemoteBiblePassage,
  getRemoteBibleTranslations,
  searchRemoteBible,
} from "@/lib/api-bible";
import { matchBibleQuotations, parseScriptureReferences } from "@/lib/scripture";
import { getNeonStorage, neonRows } from "@/lib/neon-storage";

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
        return NextResponse.json({ error: "The requested Bible translation is not available." }, { status: 404 });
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
        return NextResponse.json({ error: "Additional Bible texts are temporarily unavailable." }, { status: 502 });
      }
      throw error;
    }
  }

  if (requestedVersion) {
    const sql = await getNeonStorage();
    if (sql) {
      const [translation] = neonRows<{
        abbreviation: string;
        copyright_notice: string | null;
      }>(await sql`
        SELECT abbreviation, copyright_notice
        FROM sermonbridge_bible_translations
        WHERE abbreviation = ${requestedVersion}
      `);
      if (translation) {
        if (references.length > 5) {
          return NextResponse.json({ error: "Search up to five passage references at a time." }, { status: 400 });
        }
        if (references.length > 0) {
          const matches = await Promise.all(references.map(async (reference) => {
            const book = db.prepare("SELECT book_number FROM bible_books WHERE english_name = ?")
              .get(reference.book) as { book_number: number } | undefined;
            if (!book) return { reference, translation: requestedVersion, source: "neon", verses: [] };
            const verses = neonRows<{ verse_number: number; content: string }>(await sql`
              SELECT verse_number, content
              FROM sermonbridge_bible_verses
              WHERE abbreviation = ${requestedVersion}
                AND book_number = ${book.book_number}
                AND chapter_number = ${reference.chapter}
                AND verse_number >= COALESCE(${reference.startVerse}, verse_number)
                AND verse_number <= COALESCE(${reference.endVerse}, verse_number)
              ORDER BY verse_number
            `);
            return { reference, translation: requestedVersion, source: "neon", verses };
          }));
          return NextResponse.json({ matches, references, quotations: [] });
        }
        if (!includeQuotations) return NextResponse.json({ matches: [], references: [], quotations: [] });
        const cloudVerses = neonRows<{
          book_number: number;
          chapter_number: number;
          verse_number: number;
          content: string;
        }>(await sql`
          SELECT book_number, chapter_number, verse_number, content
          FROM sermonbridge_bible_verses
          WHERE abbreviation = ${requestedVersion} AND content ILIKE ${`%${query}%`}
          ORDER BY book_number, chapter_number, verse_number
          LIMIT 25
        `);
        const books = new Map(
          (db.prepare("SELECT book_number, english_name FROM bible_books").all() as Array<{
            book_number: number;
            english_name: string;
          }>).map((book) => [book.book_number, book.english_name]),
        );
        return NextResponse.json({
          matches: [],
          references: [],
          quotations: cloudVerses.map((verse) => ({
            reference: {
              normalized: `${books.get(verse.book_number) ?? verse.book_number} ${verse.chapter_number}:${verse.verse_number}`,
            },
            translation: requestedVersion,
            source: "neon",
            verseNumber: verse.verse_number,
            content: verse.content,
            copyright: translation.copyright_notice,
          })),
        });
      }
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
