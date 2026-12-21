import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { connection, NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import { hasMediaSignature, MAX_MEDIA_UPLOAD_BYTES, safeMediaFilename, ALLOWED_MEDIA_TYPES } from "@/lib/media-upload";
import { getNeonStorage, insertCloudMedia } from "@/lib/neon-storage";
import { getR2Storage, isR2Configured, isR2ObjectNotFound } from "@/lib/r2-storage";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  await connection();
  const { id } = await context.params;
  if (!uuidPattern.test(id)) {
    return NextResponse.json({ error: "A valid media id is required." }, { status: 400 });
  }
  if (!isR2Configured()) {
    return NextResponse.json({ error: "Cloudflare R2 is not configured on the server." }, { status: 503 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (
    typeof body.filename !== "string" ||
    !body.filename.trim() ||
    body.filename.length > 255 ||
    typeof body.contentType !== "string" ||
    !ALLOWED_MEDIA_TYPES.has(body.contentType) ||
    typeof body.byteSize !== "number" ||
    !Number.isSafeInteger(body.byteSize) ||
    body.byteSize < 1 ||
    body.byteSize > MAX_MEDIA_UPLOAD_BYTES
  ) {
    return NextResponse.json({
      error: "The uploaded file metadata is invalid or exceeds the 250 MB limit.",
    }, { status: 400 });
  }

  let sql: Awaited<ReturnType<typeof getNeonStorage>>;
  try {
    sql = await getNeonStorage();
  } catch (error) {
    console.error("Could not verify Neon while finalizing an R2 media upload.", error);
    return NextResponse.json({ error: "Persistent database storage is unavailable; the upload could not be finalized." }, { status: 503 });
  }
  const filename = safeMediaFilename(body.filename);
  const contentType = body.contentType;
  const key = `media/${id}/${filename}`;
  const kind = contentType.startsWith("image/") ? "image" : "video";
  let storage: ReturnType<typeof getR2Storage>;
  try {
    storage = getR2Storage();
  } catch (error) {
    console.error("Could not configure R2 while finalizing a media upload.", error);
    return NextResponse.json({ error: "Cloudflare R2 is unavailable; the upload could not be finalized." }, { status: 503 });
  }
  const { client, bucket } = storage;

  let uploadMatches = false;
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    if (head.ContentLength === body.byteSize && head.ContentType === contentType) {
      const object = await client.send(new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        Range: "bytes=0-15",
      }));
      const bytes = object.Body ? await object.Body.transformToByteArray() : new Uint8Array();
      uploadMatches = hasMediaSignature(bytes, contentType);
    }
  } catch (error) {
    if (isR2ObjectNotFound(error)) {
      return NextResponse.json({ error: "The uploaded file was not found in R2. Please upload it again." }, { status: 404 });
    }
    console.error("Could not verify an uploaded R2 media object.", error);
    return NextResponse.json({ error: "Could not verify the uploaded file in R2." }, { status: 502 });
  }

  if (!uploadMatches) {
    try {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch (error) {
      console.error("Could not remove an invalid R2 media upload.", error);
    }
    return NextResponse.json({
      error: "The uploaded file did not match its declared size or type and was rejected.",
    }, { status: 415 });
  }

  try {
    if (sql) {
      await insertCloudMedia(sql, {
        id,
        filename,
        object_key: key,
        content_type: contentType,
        kind,
        byte_size: body.byteSize,
      });
    } else {
      getDatabase().prepare(`
        INSERT INTO platform_media (id, filename, object_key, content_type, kind, byte_size)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          filename = excluded.filename,
          object_key = excluded.object_key,
          content_type = excluded.content_type,
          kind = excluded.kind,
          byte_size = excluded.byte_size
      `).run(id, filename, key, contentType, kind, body.byteSize);
    }
  } catch (error) {
    try {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    } catch (cleanupError) {
      console.error("Could not remove an R2 upload after its media record failed to save.", cleanupError);
    }
    console.error("Could not save an uploaded media record.", error);
    return NextResponse.json({ error: "The uploaded file could not be added to the media library." }, { status: 500 });
  }

  return NextResponse.json({ saved: true, id }, { status: 201 });
}
