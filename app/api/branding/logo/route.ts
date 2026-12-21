import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { connection } from "next/server";
import { getDatabase } from "@/lib/database";
import { getR2Storage, isR2Configured, isR2ObjectNotFound } from "@/lib/r2-storage";

export async function GET() {
  await connection();
  const db = getDatabase();
  const logo = db.prepare(`
    SELECT m.object_key FROM application_settings s
    JOIN platform_media m ON m.id = s.setting_value AND m.kind = 'image'
    WHERE s.setting_key = 'platform_logo_media_id'
  `).get() as { object_key: string } | undefined;
  if (!logo) return Response.json({ error: "No platform logo has been uploaded." }, { status: 404 });
  if (!isR2Configured()) return Response.json({ error: "Cloudflare R2 is not configured." }, { status: 503 });

  try {
    const { client, bucket } = getR2Storage();
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: logo.object_key }));
    const url = await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: bucket, Key: logo.object_key }),
      { expiresIn: 900 },
    );
    return new Response(null, {
      status: 307,
      headers: { Location: url, "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (isR2ObjectNotFound(error)) {
      return Response.json({ error: "The platform logo file is missing from R2." }, { status: 404 });
    }
    console.error("Could not retrieve the platform logo from R2.", error);
    return Response.json({ error: "Could not retrieve the platform logo from R2." }, { status: 502 });
  }
}
