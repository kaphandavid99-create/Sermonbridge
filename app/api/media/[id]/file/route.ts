import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { connection } from "next/server";
import { getDatabase } from "@/lib/database";
import { getCloudMedia, getNeonStorage } from "@/lib/neon-storage";
import { getR2Storage, isR2Configured } from "@/lib/r2-storage";
import { parseMediaRange } from "@/lib/media-range.mjs";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ id: string }> };

async function loadMedia(context: RouteContext) {
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return null;
  const sql = await getNeonStorage();
  const media = sql
    ? await getCloudMedia(sql, id)
    : getDatabase().prepare(`
      SELECT object_key, content_type FROM platform_media WHERE id = ? AND kind IN ('image', 'video')
    `).get(id) as { object_key: string; content_type: string } | undefined;
  return media ?? null;
}

export async function HEAD(_request: Request, context: RouteContext) {
  await connection();
  const media = await loadMedia(context);
  if (!media) return Response.json({ error: "Media item was not found." }, { status: 404 });
  if (!isR2Configured()) return Response.json({ error: "Cloudflare R2 is not configured." }, { status: 503 });

  try {
    const { client, bucket } = getR2Storage();
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: media.object_key }));
    return new Response(null, {
      status: 200,
      headers: {
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=3600",
        "Content-Length": String(head.ContentLength ?? 0),
        "Content-Type": media.content_type,
      },
    });
  } catch (error) {
    console.error("Could not inspect media in R2.", error);
    return Response.json({ error: "Could not inspect the media object." }, { status: 500 });
  }
}

export async function GET(request: Request, context: RouteContext) {
  await connection();
  const media = await loadMedia(context);
  if (!media) return Response.json({ error: "Media item was not found." }, { status: 404 });
  if (!isR2Configured()) return Response.json({ error: "Cloudflare R2 is not configured." }, { status: 503 });

  try {
    const { client, bucket } = getR2Storage();
    const rangeHeader = request.headers.get("range");
    let range;
    let totalSize = 0;
    if (rangeHeader) {
      const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: media.object_key }));
      totalSize = head.ContentLength ?? 0;
      range = parseMediaRange(rangeHeader, totalSize);
      if (!range) {
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${totalSize}` },
        });
      }
    }

    const object = await client.send(new GetObjectCommand({
      Bucket: bucket,
      Key: media.object_key,
      ...(range ? { Range: range.range } : {}),
    }));
    if (!object.Body) return Response.json({ error: "The media object stream was unavailable." }, { status: 502 });

    const headers = new Headers({
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
      "Content-Type": media.content_type,
    });
    let status = 200;
    if (range) {
      status = 206;
      headers.set("Content-Range", `bytes ${range.start}-${range.end}/${totalSize}`);
      headers.set("Content-Length", String(range.end - range.start + 1));
    } else if (object.ContentLength !== undefined) {
      headers.set("Content-Length", String(object.ContentLength));
    }
    return new Response(object.Body.transformToWebStream(), { status, headers });
  } catch (error) {
    console.error("Could not stream media from R2.", error);
    return Response.json({ error: "Could not stream the media object." }, { status: 500 });
  }
}
