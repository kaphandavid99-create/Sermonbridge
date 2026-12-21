import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { connection } from "next/server";
import { getDatabase } from "@/lib/database";
import { getCloudMedia, getNeonStorage } from "@/lib/neon-storage";
import { getR2Storage, isR2Configured } from "@/lib/r2-storage";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  await connection();
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return Response.json({ error: "A valid media id is required." }, { status: 400 });

  const sql = await getNeonStorage();
  const media = sql
    ? await getCloudMedia(sql, id)
    : getDatabase().prepare(`
      SELECT object_key FROM platform_media WHERE id = ? AND kind IN ('image', 'video')
    `).get(id) as { object_key: string } | undefined;
  if (!media) return Response.json({ error: "Media item was not found." }, { status: 404 });
  if (!isR2Configured()) return Response.json({ error: "Cloudflare R2 is not configured." }, { status: 503 });

  try {
    const { client, bucket } = getR2Storage();
    const url = await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: bucket, Key: media.object_key }),
      { expiresIn: 900 },
    );
    return new Response(null, {
      status: 307,
      headers: { Location: url, "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Could not retrieve media from R2.", error);
    return Response.json({ error: "Could not create a signed media URL. Check the server's R2 credentials." }, { status: 500 });
  }
}
