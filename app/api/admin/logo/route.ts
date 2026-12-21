import { getDatabase } from "@/lib/database";
import { requireSuperAdmin } from "@/lib/auth";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request) {
  const denied = await requireSuperAdmin();
  if (denied) return denied;

  let body: { logoId?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof body.logoId !== "string" || !uuidPattern.test(body.logoId)) {
    return Response.json({ error: "A valid image id is required." }, { status: 400 });
  }

  const db = getDatabase();
  const logo = db.prepare(`
    SELECT 1 FROM platform_media WHERE id = ? AND kind = 'image'
  `).get(body.logoId);
  if (!logo) return Response.json({ error: "The selected logo image was not found." }, { status: 404 });

  db.prepare(`
    INSERT INTO application_settings (setting_key, setting_value, updated_at)
    VALUES ('platform_logo_media_id', ?, CURRENT_TIMESTAMP)
    ON CONFLICT(setting_key) DO UPDATE SET
      setting_value = excluded.setting_value,
      updated_at = CURRENT_TIMESTAMP
  `).run(body.logoId);
  return Response.json({ saved: true });
}
