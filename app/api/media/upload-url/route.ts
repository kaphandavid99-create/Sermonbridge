import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ALLOWED_MEDIA_TYPES, MAX_MEDIA_UPLOAD_BYTES, safeMediaFilename } from "@/lib/media-upload";
import { getNeonStorage } from "@/lib/neon-storage";
import { getR2Storage, isR2Configured } from "@/lib/r2-storage";

export async function POST(request: NextRequest) {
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
      error: "Choose a supported image or video file that is no larger than 250 MB.",
    }, { status: 400 });
  }

  try {
    await getNeonStorage();
  } catch (error) {
    console.error("Could not verify Neon before preparing an R2 media upload.", error);
    return NextResponse.json({ error: "Persistent database storage is unavailable; the upload cannot be finalized." }, { status: 503 });
  }
  const id = randomUUID();
  const filename = safeMediaFilename(body.filename);
  const key = `media/${id}/${filename}`;

  try {
    const { uploadSigner, bucket } = getR2Storage();
    const uploadUrl = await getSignedUrl(
      uploadSigner,
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentLength: body.byteSize,
        ContentType: body.contentType,
      }),
      { expiresIn: 900, signableHeaders: new Set(["content-type"]) },
    );
    return NextResponse.json({ id, uploadUrl, expiresIn: 900 }, { status: 201 });
  } catch (error) {
    console.error("Could not create a signed R2 media upload URL.", error);
    return NextResponse.json({ error: "Could not prepare the media upload. Check the R2 configuration." }, { status: 502 });
  }
}
