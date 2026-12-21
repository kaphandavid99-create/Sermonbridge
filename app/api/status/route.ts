import { connection, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDatabase } from "@/lib/database";
import { getNeonStorage } from "@/lib/neon-storage";

export async function GET() {
  await connection();
  const isVercel = Boolean(process.env.VERCEL);
  let neon: Awaited<ReturnType<typeof getNeonStorage>>;
  try {
    neon = await getNeonStorage();
  } catch (error) {
    if (!isVercel) throw error;
    return NextResponse.json({
      database: "Neon (unavailable)",
      storageMode: "neon-unavailable",
      databaseError: error instanceof Error ? error.message : "Neon connection failed.",
      providers: {
        deepl: Boolean(process.env.DEEPL_API_KEY),
        googleTranslate: Boolean(process.env.GOOGLE_TRANSLATE_API_KEY),
        deepgram: Boolean(process.env.DEEPGRAM_API_KEY),
        bibleApi: Boolean(process.env.BIBLE_API_KEY && process.env.BIBLE_API_BASE_URL),
      },
    }, { status: 503 });
  }
  const databasePath = isVercel ? null : path.join(process.cwd(), ".data", "sermonbridge.sqlite");
  const db = isVercel || neon ? null : getDatabase();
  const bookCount = db
    ? (db.prepare("SELECT COUNT(*) AS count FROM bible_books").get() as { count: number }).count
    : null;
  const verseCount = db
    ? (db.prepare("SELECT COUNT(*) AS count FROM bible_verse_texts").get() as { count: number }).count
    : null;
  const pendingSync = db
    ? (db.prepare("SELECT COUNT(*) AS count FROM sync_queue WHERE sync_status = 'pending'").get() as { count: number }).count
    : 0;
  return NextResponse.json({
    database: neon ? "Neon (online)" : "SQLite (offline)",
    storageMode: neon ? "neon" : "sqlite-offline",
    pendingSync,
    providers: {
      deepl: Boolean(process.env.DEEPL_API_KEY),
      googleTranslate: Boolean(process.env.GOOGLE_TRANSLATE_API_KEY),
      deepgram: Boolean(process.env.DEEPGRAM_API_KEY),
      bibleApi: Boolean(process.env.BIBLE_API_KEY && process.env.BIBLE_API_BASE_URL),
    },
    databasePath,
    databaseBytes: databasePath && fs.existsSync(databasePath) ? fs.statSync(databasePath).size : 0,
    bookCount,
    verseCount,
  });
}
