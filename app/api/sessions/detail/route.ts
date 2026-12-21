import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import {
  getNeonStorage,
  mirrorScriptureToSqlite,
  mirrorSegmentToSqlite,
  mirrorSessionToSqlite,
  neonRows,
} from "@/lib/neon-storage";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type SessionRow = {
  id: string;
  public_id: string;
  title: string | null;
  preacher_name: string | null;
  started_at: string;
  ended_at: string | null;
  source_language: string | null;
  status: string;
  processing_mode: string;
  segment_count: number;
  scripture_count: number;
};
type SegmentRow = {
  sequence_number: number;
  original_language: string | null;
  original_text: string;
  translated_text: string | null;
  translation_language: string | null;
  timestamp: string;
};
type ScriptureRow = {
  public_id: string;
  session_id: string;
  book_number: number;
  english_name: string;
  french_name: string;
  chapter_number: number;
  start_verse: number | null;
  end_verse: number | null;
  confidence_score: number;
  detection_method: string;
  projected_at: string | null;
};

export async function GET(request: NextRequest) {
  const sessionId = request.nextUrl.searchParams.get("id");
  if (!sessionId || !uuidPattern.test(sessionId)) {
    return NextResponse.json({ error: "A valid session id is required." }, { status: 400 });
  }

  const sql = await getNeonStorage();
  if (sql) {
    const [session] = neonRows<SessionRow>(await sql`
      SELECT s.public_id AS id, s.public_id, s.title, s.preacher_name, s.started_at, s.ended_at,
        s.source_language, s.status, s.processing_mode,
        (SELECT COUNT(*)::INTEGER FROM sermonbridge_segments ts WHERE ts.session_id = s.public_id) AS segment_count,
        (SELECT COUNT(*)::INTEGER FROM sermonbridge_scriptures ds WHERE ds.session_id = s.public_id) AS scripture_count
      FROM sermonbridge_sessions s
      WHERE s.public_id = ${sessionId}
    `);
    if (!session) return NextResponse.json({ error: "Sermon session was not found." }, { status: 404 });

    const segments = neonRows<SegmentRow>(await sql`
      SELECT sequence_number, original_language, original_text, translated_text, translation_language, timestamp
      FROM sermonbridge_segments
      WHERE session_id = ${sessionId}
      ORDER BY sequence_number
    `);
    const scriptureRows = neonRows<ScriptureRow>(await sql`
      SELECT public_id, session_id, book_number, english_name, french_name, chapter_number,
        start_verse, end_verse, confidence_score, detection_method, projected_at
      FROM sermonbridge_scriptures
      WHERE session_id = ${sessionId}
      ORDER BY public_id
    `);
    if (!process.env.VERCEL) {
      const db = getDatabase();
      mirrorSessionToSqlite(db, session);
      for (const segment of segments) mirrorSegmentToSqlite(db, { ...segment, session_id: sessionId });
      for (const scripture of scriptureRows) mirrorScriptureToSqlite(db, scripture);
    }
    const scriptures = scriptureRows.map(({ english_name, french_name, ...scripture }) => ({
      english_name,
      french_name,
      chapter_number: scripture.chapter_number,
      start_verse: scripture.start_verse,
      end_verse: scripture.end_verse,
      confidence_score: scripture.confidence_score,
      detection_method: scripture.detection_method,
      projected_at: scripture.projected_at,
    }));
    return NextResponse.json({ session, segments, scriptures, storage: "neon" });
  }

  const db = getDatabase();
  const session = db.prepare(`
    SELECT public_id AS id, title, preacher_name, started_at, ended_at, source_language, status, processing_mode
    FROM sermon_sessions WHERE public_id = ?
  `).get(sessionId) as Record<string, unknown> | undefined;
  if (!session) return NextResponse.json({ error: "Sermon session was not found." }, { status: 404 });

  const segments = db.prepare(`
    SELECT sequence_number, original_language, original_text, translated_text, translation_language, timestamp
    FROM transcription_segments
    WHERE session_id = (SELECT id FROM sermon_sessions WHERE public_id = ?)
    ORDER BY sequence_number
  `).all(sessionId);
  const scriptures = db.prepare(`
    SELECT b.english_name, b.french_name, d.chapter_number, d.start_verse, d.end_verse,
      d.confidence_score, d.detection_method, d.projected_at
    FROM detected_scriptures d
    JOIN bible_books b ON b.id = d.book_id
    WHERE d.session_id = (SELECT id FROM sermon_sessions WHERE public_id = ?)
    ORDER BY d.id
  `).all(sessionId);
  return NextResponse.json({ session, segments, scriptures, storage: "sqlite-offline" });
}
