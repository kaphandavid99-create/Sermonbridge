import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import { getNeonStorage } from "@/lib/neon-storage";

export async function POST() {
  const sql = await getNeonStorage();
  const pendingSync = sql
    ? 0
    : (getDatabase().prepare("SELECT COUNT(*) AS count FROM sync_queue WHERE sync_status = 'pending'").get() as { count: number }).count;
  return NextResponse.json({
    storage: sql ? "neon" : "sqlite-offline",
    pendingSync,
  });
}
