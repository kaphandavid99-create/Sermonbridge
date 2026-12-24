import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import {
  getNeonStorage,
  mirrorSessionToSqlite,
  neonRows,
  queueOfflineChange,
} from "@/lib/neon-storage";

type SessionRow = {
  public_id: string;
  title: string | null;
  preacher_name: string | null;
  started_at: string;
  ended_at: string | null;
  source_language: string | null;
  status: string;
  processing_mode: string;
  segment_count?: number;
  translated_count?: number;
  scripture_count?: number;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET() {
  const sql = await getNeonStorage();
  if (sql) {
    const sessions = neonRows<SessionRow>(await sql`
      SELECT s.public_id AS id, s.public_id, s.title, s.preacher_name, s.started_at, s.ended_at,
        s.source_language, s.status, s.processing_mode,
        (SELECT COUNT(*)::INTEGER FROM sermonbridge_segments ts WHERE ts.session_id = s.public_id) AS segment_count,
        (SELECT COUNT(*)::INTEGER FROM sermonbridge_segments ts
          WHERE ts.session_id = s.public_id AND ts.translated_text IS NOT NULL AND BTRIM(ts.translated_text) <> '') AS translated_count,
        (SELECT COUNT(*)::INTEGER FROM sermonbridge_scriptures ds WHERE ds.session_id = s.public_id) AS scripture_count
      FROM sermonbridge_sessions s
      ORDER BY s.started_at DESC
    `);
    if (!process.env.VERCEL) {
      const db = getDatabase();
      for (const session of sessions) mirrorSessionToSqlite(db, session);
    }
    return NextResponse.json({ sessions, storage: "neon" });
  }

  const db = getDatabase();
  const sessions = db.prepare(`
    SELECT s.public_id AS id, s.title, s.preacher_name, s.started_at, s.ended_at,
      s.source_language, s.status, s.processing_mode,
      (SELECT COUNT(*) FROM transcription_segments ts WHERE ts.session_id = s.id) AS segment_count,
      (SELECT COUNT(*) FROM transcription_segments ts
        WHERE ts.session_id = s.id AND ts.translated_text IS NOT NULL AND TRIM(ts.translated_text) <> '') AS translated_count,
      (SELECT COUNT(*) FROM detected_scriptures ds WHERE ds.session_id = s.id) AS scripture_count
    FROM sermon_sessions s
    ORDER BY s.started_at DESC
  `).all();
  return NextResponse.json({ sessions, storage: "sqlite-offline" });
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Please check the information and try again." }, { status: 400 });
  }
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "Untitled service";
  const preacherName = typeof body.preacherName === "string" ? body.preacherName.trim().slice(0, 120) : null;
  const sourceLanguage = body.sourceLanguage === "en" || body.sourceLanguage === "fr" ? body.sourceLanguage : "auto";
  const processingMode = body.processingMode === "online" ? "online" : "offline";
  const publicId = randomUUID();
  const startedAt = new Date().toISOString();
  const session: SessionRow = {
    public_id: publicId,
    title: title || "Untitled service",
    preacher_name: preacherName,
    started_at: startedAt,
    ended_at: null,
    source_language: sourceLanguage,
    status: "active",
    processing_mode: processingMode,
  };
  const sql = await getNeonStorage();
  if (sql) {
    await sql`INSERT INTO sermonbridge_sessions
      (public_id, title, preacher_name, started_at, source_language, status, processing_mode)
      VALUES (${publicId}, ${session.title}, ${preacherName}, ${startedAt}, ${sourceLanguage}, 'active', ${processingMode})`;
    if (!process.env.VERCEL) mirrorSessionToSqlite(getDatabase(), session);
    return NextResponse.json({ id: publicId, storage: "neon" }, { status: 201 });
  }

  const db = getDatabase();
  db.prepare(`
    INSERT INTO sermon_sessions
      (public_id, title, preacher_name, started_at, source_language, status, processing_mode)
    VALUES (?, ?, ?, ?, ?, 'active', ?)
  `).run(publicId, session.title, preacherName, startedAt, sourceLanguage, processingMode);
  queueOfflineChange(db, "session", publicId);
  return NextResponse.json({ id: publicId, storage: "sqlite-offline" }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Please check the information and try again." }, { status: 400 });
  }
  if (typeof body.id !== "string" || !uuidPattern.test(body.id) || body.action !== "finish") {
    return NextResponse.json({ error: "A valid session id and finish action are required." }, { status: 400 });
  }

  const sql = await getNeonStorage();
  if (sql) {
    const [session] = neonRows<SessionRow>(await sql`
      UPDATE sermonbridge_sessions
      SET status = 'completed', ended_at = ${new Date().toISOString()}
      WHERE public_id = ${body.id} AND status = 'active'
      RETURNING public_id, title, preacher_name, started_at, ended_at, source_language, status, processing_mode
    `);
    if (!session) return NextResponse.json({ error: "Active sermon session was not found." }, { status: 404 });
    if (!process.env.VERCEL) mirrorSessionToSqlite(getDatabase(), session);
    return NextResponse.json({ completed: true, storage: "neon" });
  }

  const db = getDatabase();
  const result = db.prepare(`
    UPDATE sermon_sessions
    SET status = 'completed', ended_at = CURRENT_TIMESTAMP
    WHERE public_id = ? AND status = 'active'
  `).run(body.id);
  if (result.changes === 0) {
    return NextResponse.json({ error: "Active sermon session was not found." }, { status: 404 });
  }
  queueOfflineChange(db, "session", body.id);
  return NextResponse.json({ completed: true, storage: "sqlite-offline" });
}
