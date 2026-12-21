import { DeleteObjectCommand, PutObjectCommand, S3ServiceException } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { connection, NextRequest } from "next/server";
import { getDatabase } from "@/lib/database";
import {
  deleteCloudMedia,
  getCloudMedia,
  getNeonStorage,
  insertCloudMedia,
  listCloudMedia,
} from "@/lib/neon-storage";
import { getR2Storage, isR2Configured } from "@/lib/r2-storage";

const maximumUploadBytes = 250 * 1024 * 1024;
const allowedTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type MediaRow = {
  id: string;
  filename: string;
  content_type: string;
  kind: "image" | "video";
  byte_size: number;
  created_at: string;
};

function hasSignature(bytes: Uint8Array, contentType: string) {
  const startsWith = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  if (contentType === "image/jpeg") return startsWith(0xff, 0xd8, 0xff);
  if (contentType === "image/png") return startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (contentType === "image/gif") {
    return String.fromCharCode(...bytes.slice(0, 6)) === "GIF87a" ||
      String.fromCharCode(...bytes.slice(0, 6)) === "GIF89a";
  }
  if (contentType === "image/webp") {
    return String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  }
  if (contentType === "video/webm") return startsWith(0x1a, 0x45, 0xdf, 0xa3);
  if (contentType === "video/mp4" || contentType === "video/quicktime") {
    return String.fromCharCode(...bytes.slice(4, 8)) === "ftyp";
  }
  return false;
}

function safeFilename(filename: string) {
  return filename.replace(/[\\/\u0000-\u001f\u007f]/g, "_").slice(0, 120) || "media-upload";
}

export async function GET() {
  await connection();
  const sql = await getNeonStorage();
  const media = sql
    ? await listCloudMedia(sql)
    : getDatabase().prepare(`
      SELECT id, filename, content_type, kind, byte_size, created_at
      FROM platform_media
      WHERE kind IN ('image', 'video')
      ORDER BY created_at DESC, rowid DESC
    `).all() as MediaRow[];
  return Response.json({ media }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  if (!isR2Configured()) {
    return Response.json({ error: "Cloudflare R2 is not configured on the server." }, { status: 503 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maximumUploadBytes + 1024 * 1024) {
    return Response.json({ error: "Media files must be 250 MB or smaller." }, { status: 413 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "The upload request must contain a valid media file." }, { status: 400 });
  }
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: "Choose an image or video file to upload." }, { status: 400 });
  }
  if (file.size > maximumUploadBytes) {
    return Response.json({ error: "Media files must be 250 MB or smaller." }, { status: 413 });
  }
  if (!allowedTypes.has(file.type)) {
    return Response.json({ error: "Supported files are JPEG, PNG, WebP, GIF, MP4, WebM, and MOV." }, { status: 415 });
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (error) {
    console.error("Could not read an uploaded media file.", error);
    return Response.json({ error: "The uploaded file could not be read." }, { status: 400 });
  }
  if (!hasSignature(bytes, file.type)) {
    return Response.json({ error: "The file contents do not match the selected image or video type." }, { status: 415 });
  }

  const id = randomUUID();
  const kind = file.type.startsWith("image/") ? "image" : "video";
  const filename = safeFilename(file.name);
  const key = `media/${id}/${filename}`;
  const sql = await getNeonStorage();
  try {
    const { client, bucket } = getR2Storage();
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: bytes,
      ContentLength: bytes.byteLength,
      ContentType: file.type,
    }));

    try {
      if (sql) {
        await insertCloudMedia(sql, {
          id,
          filename,
          object_key: key,
          content_type: file.type,
          kind,
          byte_size: bytes.byteLength,
        });
      } else {
        getDatabase().prepare(`
          INSERT INTO platform_media (id, filename, object_key, content_type, kind, byte_size)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, filename, key, file.type, kind, bytes.byteLength);
      }
    } catch (error) {
      try {
        await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      } catch (cleanupError) {
        console.error("Could not remove an R2 upload after its media record failed to save.", cleanupError);
      }
      throw error;
    }

    return Response.json({ saved: true, id }, { status: 201 });
  } catch (error) {
    console.error("Could not save uploaded media to R2.", error);
    if (error instanceof S3ServiceException &&
      (error.name === "AccessDenied" || error.$metadata.httpStatusCode === 403)) {
      return Response.json({
        error: "R2 denied the media upload. The configured token needs Object Read & Write permission on the bucket named by R2_BUCKET_NAME.",
      }, { status: 403 });
    }
    return Response.json({ error: "The media could not be uploaded to Cloudflare R2." }, { status: 502 });
  }
}

export async function DELETE(request: NextRequest) {
  if (!isR2Configured()) {
    return Response.json({ error: "Cloudflare R2 is not configured on the server." }, { status: 503 });
  }

  let body: { id?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof body.id !== "string" || !uuidPattern.test(body.id)) {
    return Response.json({ error: "A valid media id is required." }, { status: 400 });
  }

  const sql = await getNeonStorage();
  const media = sql
    ? await getCloudMedia(sql, body.id)
    : getDatabase().prepare(`
      SELECT object_key FROM platform_media WHERE id = ? AND kind IN ('image', 'video')
    `).get(body.id) as { object_key: string } | undefined;
  if (!media) return Response.json({ error: "Media item was not found." }, { status: 404 });

  try {
    const { client, bucket } = getR2Storage();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: media.object_key }));
    if (sql) {
      await deleteCloudMedia(sql, body.id);
    } else {
      const db = getDatabase();
      db.transaction(() => {
        db.prepare("DELETE FROM platform_media WHERE id = ?").run(body.id);
        db.prepare(`
          DELETE FROM application_settings
          WHERE setting_key = 'platform_logo_media_id' AND setting_value = ?
        `).run(body.id);
      })();
    }
    return Response.json({ deleted: true });
  } catch (error) {
    console.error("Could not delete uploaded media from R2.", error);
    return Response.json({ error: "The media could not be deleted. Check the R2 token's Object Read & Write access." }, { status: 502 });
  }
}
