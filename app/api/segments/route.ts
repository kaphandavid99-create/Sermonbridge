import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import {
  getNeonStorage,
  mirrorSegmentToSqlite,
  neonRows,
  queueOfflineChange,
  upsertSegment,
} from "@/lib/neon-storage";

type SegmentPayload = {
  sessionId?: unknown;
  sequenceNumber?: unknown;
  originalText?: unknown;
  originalLanguage?: unknown;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  let body: SegmentPayload;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Please check the information and try again." }, { status: 400 });
  }

  if (
    typeof body.sessionId !== "string" ||
    !uuidPattern.test(body.sessionId) ||
    !Number.isSafeInteger(body.sequenceNumber) ||
    typeof body.originalText !== "string" ||
    !body.originalText.trim() ||
    body.originalText.length > 10_000 ||
    (body.originalLanguage !== "en" && body.originalLanguage !== "fr")
  ) {
    return NextResponse.json({ error: "Valid session, sequence, language, and transcript text are required." }, { status: 400 });
  }

  const sessionId = body.sessionId;
  const sequenceNumber = body.sequenceNumber as number;
  const originalText = body.originalText.trim();
  const originalLanguage = body.originalLanguage;
  const timestamp = new Date().toISOString();
  const sql = await getNeonStorage();

  if (sql) {
    const [session] = neonRows<{ status: string }>(await sql`SELECT status FROM sermonbridge_sessions WHERE public_id = ${sessionId}`);
    if (!session || session.status !== "active") {
      return NextResponse.json({ error: "Active sermon session was not found." }, { status: 404 });
    }

    const segment = {
      session_id: sessionId,
      sequence_number: sequenceNumber,
      original_language: originalLanguage,
      original_text: originalText,
      translated_text: null,
      translation_language: null,
      timestamp,
    };
    await upsertSegment(sql, segment);
    if (!process.env.VERCEL) mirrorSegmentToSqlite(getDatabase(), segment);
    return NextResponse.json({ id: `${sessionId}-${sequenceNumber}`, storage: "neon" }, { status: 201 });
  }

  const db = getDatabase();
  const localSession = db.prepare("SELECT id FROM sermon_sessions WHERE public_id = ? AND status = 'active'").get(sessionId) as { id: number } | undefined;
  if (!localSession) return NextResponse.json({ error: "Active sermon session was not found." }, { status: 404 });

  try {
    db.prepare(`
      INSERT INTO transcription_segments
        (session_id, sequence_number, original_language, original_text, timestamp)
      VALUES (?, ?, ?, ?, ?)
    `).run(localSession.id, sequenceNumber, originalLanguage, originalText, timestamp);
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE constraint failed")) {
      return NextResponse.json({ error: "A transcript segment already exists at this sequence number." }, { status: 409 });
    }
    throw error;
  }
  queueOfflineChange(db, "segment", `${sessionId}:${sequenceNumber}`);
  return NextResponse.json({ id: `${sessionId}-${sequenceNumber}`, storage: "sqlite-offline" }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Please check the information and try again." }, { status: 400 });
  }
  if (
    typeof body.sessionId !== "string" ||
    !uuidPattern.test(body.sessionId) ||
    !Number.isSafeInteger(body.sequenceNumber) ||
    typeof body.translatedText !== "string" ||
    body.translatedText.length > 10_000 ||
    (body.translationLanguage !== "en" && body.translationLanguage !== "fr")
  ) {
    return NextResponse.json({ error: "Valid session, sequence, translation, and language are required." }, { status: 400 });
  }

  const sessionId = body.sessionId;
  const sequenceNumber = body.sequenceNumber as number;
  const translatedText = body.translatedText.trim();
  const translationLanguage = body.translationLanguage;
  const sql = await getNeonStorage();
  if (sql) {
    const [segment] = neonRows<{
      session_id: string;
      sequence_number: number;
      original_language: string | null;
      original_text: string;
      translated_text: string | null;
      translation_language: string | null;
      timestamp: string;
    }>(await sql`
      UPDATE sermonbridge_segments
      SET translated_text = ${translatedText}, translation_language = ${translationLanguage}
      WHERE session_id = ${sessionId} AND sequence_number = ${sequenceNumber}
      RETURNING session_id, sequence_number, original_language, original_text, translated_text, translation_language, timestamp
    `);
    if (!segment) return NextResponse.json({ error: "Transcript segment was not found." }, { status: 404 });
    if (!process.env.VERCEL) mirrorSegmentToSqlite(getDatabase(), segment);
    return NextResponse.json({ saved: true, storage: "neon" });
  }

  const db = getDatabase();
  const session = db.prepare("SELECT id FROM sermon_sessions WHERE public_id = ?").get(sessionId) as { id: number } | undefined;
  if (!session) return NextResponse.json({ error: "Transcript segment was not found." }, { status: 404 });
  const result = db.prepare(`
    UPDATE transcription_segments
    SET translated_text = ?, translation_language = ?
    WHERE session_id = ? AND sequence_number = ?
  `).run(translatedText, translationLanguage, session.id, sequenceNumber);
  if (result.changes === 0) return NextResponse.json({ error: "Transcript segment was not found." }, { status: 404 });
  queueOfflineChange(db, "segment", `${sessionId}:${sequenceNumber}`);
  return NextResponse.json({ saved: true, storage: "sqlite-offline" });
}
