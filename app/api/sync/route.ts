import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import { getNeonStorage } from "@/lib/neon-storage";

export async function POST() {
  const db = getDatabase();
  const sql = await getNeonStorage();
  const pendingSync = (db.prepare("SELECT COUNT(*) AS count FROM sync_queue WHERE sync_status = 'pending'").get() as { count: number }).count;
  return NextResponse.json({
    storage: sql ? "neon" : "sqlite-offline",
    pendingSync,
  });
}
