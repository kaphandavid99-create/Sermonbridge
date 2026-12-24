import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import {
  getNeonStorage,
  mirrorScriptureToSqlite,
  queueOfflineChange,
  upsertScripture,
} from "@/lib/neon-storage";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Please check the information and try again." }, { status: 400 });
  }

  const sessionId = body.sessionId;
  const bookName = body.book;
  const chapter = body.chapter;
  const startVerse = body.startVerse ?? null;
  const endVerse = body.endVerse ?? null;
  const confidence = body.confidence;

  if (
    typeof sessionId !== "string" ||
    !uuidPattern.test(sessionId) ||
    typeof bookName !== "string" ||
    !Number.isSafeInteger(chapter) ||
    Number(chapter) < 1 ||
    (startVerse !== null && (!Number.isSafeInteger(startVerse) || Number(startVerse) < 1)) ||
    (endVerse !== null && (!Number.isSafeInteger(endVerse) || Number(endVerse) < 1)) ||
    (startVerse !== null && endVerse !== null && Number(endVerse) < Number(startVerse)) ||
    typeof confidence !== "number" ||
    confidence < 0 ||
    confidence > 1 ||
    typeof body.method !== "string"
  ) {
    return NextResponse.json({ error: "A valid session, book, chapter, confidence, and detection method are required." }, { status: 400 });
  }

  const db = getDatabase();
  const book = db.prepare("SELECT id, book_number, english_name, french_name FROM bible_books WHERE english_name = ?").get(bookName) as {
    id: number;
    book_number: number;
    english_name: string;
    french_name: string;
  } | undefined;
  if (!book) return NextResponse.json({ error: "Bible book was not found." }, { status: 404 });

  const sql = await getNeonStorage();
  if (sql) {
    const sessionResult = await sql`SELECT public_id FROM sermonbridge_sessions WHERE public_id = ${sessionId}`;
    const sessionRows = Array.isArray(sessionResult) ? sessionResult : sessionResult.rows;
    const session = sessionRows[0];
    if (!session) return NextResponse.json({ error: "Sermon session was not found." }, { status: 404 });
    const existingResult = await sql`
      SELECT public_id FROM sermonbridge_scriptures
      WHERE session_id = ${sessionId} AND book_number = ${book.book_number}
        AND chapter_number = ${chapter}
        AND start_verse IS NOT DISTINCT FROM ${startVerse}
        AND end_verse IS NOT DISTINCT FROM ${endVerse}
      LIMIT 1
    `;
    const existingRows = Array.isArray(existingResult) ? existingResult : existingResult.rows;
    const existing = existingRows[0];
    if (existing && !Array.isArray(existing) && typeof existing.public_id === "string") {
      return NextResponse.json({ id: existing.public_id, duplicate: true });
    }

    const scripture = {
      public_id: randomUUID(),
      session_id: sessionId,
      book_number: book.book_number,
      english_name: book.english_name,
      french_name: book.french_name,
      chapter_number: chapter as number,
      start_verse: startVerse as number | null,
      end_verse: endVerse as number | null,
      confidence_score: confidence,
      detection_method: body.method.slice(0, 40),
      projected_at: new Date().toISOString(),
    };
    await upsertScripture(sql, scripture);
    if (!process.env.VERCEL) mirrorScriptureToSqlite(db, scripture);
    return NextResponse.json({ id: scripture.public_id, storage: "neon" }, { status: 201 });
  }

  const session = db.prepare("SELECT id FROM sermon_sessions WHERE public_id = ?").get(sessionId) as { id: number } | undefined;
  if (!session) return NextResponse.json({ error: "Sermon session was not found." }, { status: 404 });
  const existing = db.prepare(`
    SELECT public_id FROM detected_scriptures
    WHERE session_id = ? AND book_id = ? AND chapter_number = ?
      AND start_verse IS ? AND end_verse IS ?
  `).get(session.id, book.id, chapter, startVerse, endVerse) as { public_id: string } | undefined;
  if (existing) return NextResponse.json({ id: existing.public_id, duplicate: true });

  const publicId = randomUUID();
  db.prepare(`
    INSERT INTO detected_scriptures
      (public_id, session_id, book_id, chapter_number, start_verse, end_verse, confidence_score, detection_method, projected_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `).run(publicId, session.id, book.id, chapter, startVerse, endVerse, confidence, body.method.slice(0, 40));
  queueOfflineChange(db, "scripture", publicId);
  return NextResponse.json({ id: publicId, storage: "sqlite-offline" }, { status: 201 });
}
