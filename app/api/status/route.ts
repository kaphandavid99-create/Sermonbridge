import { connection, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getDatabase } from "@/lib/database";
import { getNeonStorage } from "@/lib/neon-storage";

export async function GET() {
  await connection();
  const db = getDatabase();
  const neon = await getNeonStorage();
  const databasePath = path.join(process.cwd(), ".data", "sermonbridge.sqlite");
  const bookCount = (db.prepare("SELECT COUNT(*) AS count FROM bible_books").get() as { count: number }).count;
  const verseCount = (db.prepare("SELECT COUNT(*) AS count FROM bible_verse_texts").get() as { count: number }).count;
  const pendingSync = (db.prepare("SELECT COUNT(*) AS count FROM sync_queue WHERE sync_status = 'pending'").get() as { count: number }).count;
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
    databaseBytes: fs.existsSync(databasePath) ? fs.statSync(databasePath).size : 0,
    bookCount,
    verseCount,
  });
}
