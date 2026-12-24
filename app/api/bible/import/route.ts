import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import { getNeonStorage } from "@/lib/neon-storage";

type ImportVerse = {
  book_number?: unknown;
  chapter?: unknown;
  verse?: unknown;
  content?: unknown;
};

type ImportPayload = {
  translation?: {
    name?: unknown;
    language?: unknown;
    abbreviation?: unknown;
    copyright_notice?: unknown;
    license_information?: unknown;
  };
  verses?: ImportVerse[];
};

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_VERSES = 50_000;

export async function POST(request: NextRequest) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Please choose a Bible file to import." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Please select a Bible file to import." }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ error: "The Bible file must be between 1 byte and 50 MB." }, { status: 413 });
  }

  let payload: ImportPayload;
  try {
    payload = JSON.parse(await file.text()) as ImportPayload;
  } catch {
    return NextResponse.json({ error: "The selected file is not a valid Bible file." }, { status: 400 });
  }

  const translation = payload.translation;
  const verses = payload.verses;
  if (
    !translation ||
    typeof translation.name !== "string" ||
    !translation.name.trim() ||
    typeof translation.abbreviation !== "string" ||
    !/^[A-Za-z0-9_-]{2,12}$/.test(translation.abbreviation) ||
    (translation.language !== "en" && translation.language !== "fr") ||
    typeof translation.license_information !== "string" ||
    !translation.license_information.trim() ||
    !Array.isArray(verses) ||
    verses.length === 0 ||
    verses.length > MAX_VERSES
  ) {
    return NextResponse.json({
      error: "Translation metadata, a license notice, and 1–50,000 verse records are required.",
    }, { status: 400 });
  }

  const translationName = translation.name.trim().slice(0, 120);
  const translationLanguage = translation.language;
  const abbreviation = translation.abbreviation.toUpperCase();
  const copyrightNotice = typeof translation.copyright_notice === "string"
    ? translation.copyright_notice.trim().slice(0, 500)
    : null;
  const licenseInformation = translation.license_information.trim().slice(0, 1000);

  for (const verse of verses) {
    if (
      !Number.isSafeInteger(verse.book_number) ||
      Number(verse.book_number) < 1 ||
      Number(verse.book_number) > 66 ||
      !Number.isSafeInteger(verse.chapter) ||
      Number(verse.chapter) < 1 ||
      !Number.isSafeInteger(verse.verse) ||
      Number(verse.verse) < 1 ||
      typeof verse.content !== "string" ||
      !verse.content.trim() ||
      verse.content.length > 10_000
    ) {
      return NextResponse.json({ error: "Every verse must have a valid book number, chapter, verse, and text." }, { status: 400 });
    }
  }

  const sql = await getNeonStorage();
  if (sql) {
    await sql`INSERT INTO sermonbridge_bible_translations
      (abbreviation, name, language, copyright_notice, license_information)
      VALUES (${abbreviation}, ${translationName}, ${translationLanguage}, ${copyrightNotice}, ${licenseInformation})
      ON CONFLICT (abbreviation) DO UPDATE SET
        name = EXCLUDED.name,
        language = EXCLUDED.language,
        copyright_notice = EXCLUDED.copyright_notice,
        license_information = EXCLUDED.license_information`;

    const uniqueVerses = new Map<string, { book_number: number; chapter: number; verse: number; content: string }>();
    for (const verse of verses) {
      const item = {
        book_number: verse.book_number as number,
        chapter: verse.chapter as number,
        verse: verse.verse as number,
        content: (verse.content as string).trim(),
      };
      uniqueVerses.set(`${item.book_number}:${item.chapter}:${item.verse}`, item);
    }
    const importRows = Array.from(uniqueVerses.values());
    for (let offset = 0; offset < importRows.length; offset += 500) {
      const batch = JSON.stringify(importRows.slice(offset, offset + 500));
      await sql`INSERT INTO sermonbridge_bible_verses
        (abbreviation, book_number, chapter_number, verse_number, content)
        SELECT ${abbreviation}, verse.book_number, verse.chapter, verse.verse, verse.content
        FROM jsonb_to_recordset(${batch}::jsonb) AS verse(
          book_number INTEGER, chapter INTEGER, verse INTEGER, content TEXT
        )
        ON CONFLICT (abbreviation, book_number, chapter_number, verse_number)
        DO UPDATE SET content = EXCLUDED.content`;
    }
    return NextResponse.json({
      imported: true,
      translationId: abbreviation,
      abbreviation,
      verseCount: importRows.length,
      licenseInformation,
    }, { status: 201 });
  }

  const db = getDatabase();
  const bookLookup = db.prepare("SELECT id FROM bible_books WHERE book_number = ?");
  const missingBook = verses.find((verse) => !bookLookup.get(verse.book_number as number));
  if (missingBook) return NextResponse.json({ error: `Bible book number ${missingBook.book_number} is not available locally.` }, { status: 400 });

  const importVerses = db.transaction(() => {
    db.prepare(`
      INSERT INTO bible_translations (name, language, abbreviation, copyright_notice, license_information)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(abbreviation) DO UPDATE SET
        name = excluded.name,
        language = excluded.language,
        copyright_notice = excluded.copyright_notice,
        license_information = excluded.license_information
    `).run(
      translationName,
      translationLanguage,
      abbreviation,
      copyrightNotice,
      licenseInformation,
    );
    const translationRow = db.prepare("SELECT id FROM bible_translations WHERE abbreviation = ?").get(abbreviation) as { id: number };
    const insertChapter = db.prepare("INSERT OR IGNORE INTO bible_chapters (book_id, chapter_number) VALUES (?, ?)");
    const findChapter = db.prepare("SELECT id FROM bible_chapters WHERE book_id = ? AND chapter_number = ?");
    const insertVerse = db.prepare("INSERT OR IGNORE INTO bible_verses (chapter_id, verse_number) VALUES (?, ?)");
    const findVerse = db.prepare("SELECT id FROM bible_verses WHERE chapter_id = ? AND verse_number = ?");
    const saveText = db.prepare(`
      INSERT INTO bible_verse_texts (verse_id, translation_id, content) VALUES (?, ?, ?)
      ON CONFLICT(verse_id, translation_id) DO UPDATE SET content = excluded.content
    `);

    for (const verse of verses) {
      const book = bookLookup.get(verse.book_number as number) as { id: number };
      insertChapter.run(book.id, verse.chapter);
      const chapter = findChapter.get(book.id, verse.chapter) as { id: number };
      insertVerse.run(chapter.id, verse.verse);
      const verseRow = findVerse.get(chapter.id, verse.verse) as { id: number };
      saveText.run(verseRow.id, translationRow.id, (verse.content as string).trim());
    }
    return translationRow.id;
  });

  const translationId = importVerses();
  return NextResponse.json({
    imported: true,
    translationId,
    abbreviation,
    verseCount: verses.length,
    licenseInformation,
  }, { status: 201 });
}
