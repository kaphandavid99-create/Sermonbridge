import { connection } from "next/server";
import { getDatabase } from "@/lib/database";

export async function GET() {
  await connection();
  const db = getDatabase();
  const logo = db.prepare(`
    SELECT m.id FROM application_settings s
    JOIN platform_media m ON m.id = s.setting_value AND m.kind = 'image'
    WHERE s.setting_key = 'platform_logo_media_id'
  `).get() as { id: string } | undefined;

  return Response.json({
    logoUrl: logo ? `/api/branding/logo?v=${encodeURIComponent(logo.id)}` : null,
  }, { headers: { "Cache-Control": "no-store" } });
}
