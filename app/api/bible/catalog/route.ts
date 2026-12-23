import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";

type CatalogBook = {
  book_number: number;
  english_name: string;
  french_name: string;
  testament: "Old Testament" | "New Testament";
};

export async function GET() {
  try {
    const db = getDatabase();
    const books = db.prepare(`
      SELECT book_number, english_name, french_name, testament
      FROM bible_books
      ORDER BY book_number
    `).all() as CatalogBook[];
    const chapters = db.prepare(`
      SELECT b.book_number, c.chapter_number,
        MAX(v.verse_number) AS verse_count
      FROM bible_books b
      JOIN bible_chapters c ON c.book_id = b.id
      JOIN bible_verses v ON v.chapter_id = c.id
      GROUP BY b.book_number, c.chapter_number
      ORDER BY b.book_number, c.chapter_number
    `).all() as Array<{ book_number: number; chapter_number: number; verse_count: number }>;

    const chapterMap = new Map<number, Array<{ chapter: number; verseCount: number }>>();
    for (const row of chapters) {
      const current = chapterMap.get(row.book_number) ?? [];
      current.push({ chapter: row.chapter_number, verseCount: row.verse_count });
      chapterMap.set(row.book_number, current);
    }

    return NextResponse.json({
      books: books.map((book) => ({
        ...book,
        chapters: chapterMap.get(book.book_number) ?? [],
      })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Could not load the Bible catalog.", error);
    return NextResponse.json({ error: "Could not load the Bible catalog." }, { status: 500 });
  }
}
