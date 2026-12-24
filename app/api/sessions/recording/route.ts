import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3ServiceException } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import { getNeonStorage, neonRows } from "@/lib/neon-storage";
import { getR2Storage, isR2Configured, isR2ObjectNotFound } from "@/lib/r2-storage";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maximumRecordingBytes = 250 * 1024 * 1024;

function getSessionId(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  return id && uuidPattern.test(id) ? id : null;
}

async function sessionExists(sessionId: string) {
  const sql = await getNeonStorage();
  if (sql) {
    const [session] = neonRows<{ public_id: string }>(await sql`
      SELECT public_id FROM sermonbridge_sessions WHERE public_id = ${sessionId}
    `);
    return Boolean(session);
  }
  return Boolean(getDatabase().prepare(
    "SELECT 1 FROM sermon_sessions WHERE public_id = ?",
  ).get(sessionId));
}

function recordingKey(sessionId: string) {
  return `sermons/${sessionId}/recording.webm`;
}

export async function POST(request: NextRequest) {
  const sessionId = getSessionId(request);
  if (!sessionId) {
    return NextResponse.json({ error: "A valid session id is required." }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Please check the information and try again." }, { status: 400 });
  }
  const contentType = body.contentType;
  const byteSize = body.byteSize;
  if (
    (contentType !== "audio/webm" && contentType !== "audio/webm;codecs=opus") ||
    typeof byteSize !== "number" ||
    !Number.isSafeInteger(byteSize) ||
    byteSize < 1
  ) {
    return NextResponse.json({ error: "Valid WebM audio metadata is required." }, { status: 400 });
  }
  if (!isR2Configured()) {
    return NextResponse.json({ error: "Audio recording storage is not available." }, { status: 503 });
  }
  if (byteSize > maximumRecordingBytes) {
    return NextResponse.json({ error: "The recording exceeds the 250 MB upload limit." }, { status: 413 });
  }
  if (!await sessionExists(sessionId)) {
    return NextResponse.json({ error: "Sermon session was not found." }, { status: 404 });
  }

  try {
    const { uploadSigner, bucket } = getR2Storage();
    const uploadUrl = await getSignedUrl(
      uploadSigner,
      new PutObjectCommand({
        Bucket: bucket,
        Key: recordingKey(sessionId),
        ContentLength: byteSize,
        ContentType: contentType,
      }),
      { expiresIn: 900, signableHeaders: new Set(["content-type"]) },
    );
    return NextResponse.json({ uploadUrl, expiresIn: 900 }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Could not create a signed R2 sermon recording upload URL.", error);
    if (error instanceof S3ServiceException &&
      (error.name === "AccessDenied" || error.$metadata.httpStatusCode === 403)) {
      return NextResponse.json({ error: "We couldn't prepare the audio recording upload. Please check the storage settings." }, { status: 403 });
    }
    return NextResponse.json({ error: "We couldn't prepare the audio recording upload. Please try again." }, { status: 502 });
  }
}

export async function HEAD(request: NextRequest) {
  const sessionId = getSessionId(request);
  if (!sessionId || !await sessionExists(sessionId)) return new Response(null, { status: 404 });
  if (!isR2Configured()) return new Response(null, { status: 503 });

  try {
    const { client, bucket } = getR2Storage();
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: recordingKey(sessionId) }));
    return new Response(null, { status: 204 });
  } catch (error) {
    if (isR2ObjectNotFound(error)) return new Response(null, { status: 404 });
    console.error("Could not check for an R2 sermon recording.", error);
    return new Response(null, { status: 502 });
  }
}

export async function GET(request: NextRequest) {
  const sessionId = getSessionId(request);
  if (!sessionId) return NextResponse.json({ error: "A valid session id is required." }, { status: 400 });
  if (!await sessionExists(sessionId)) return NextResponse.json({ error: "Sermon session was not found." }, { status: 404 });
  if (!isR2Configured()) return NextResponse.json({ error: "Audio recording storage is not available." }, { status: 503 });

  try {
    const { client, bucket } = getR2Storage();
    const key = recordingKey(sessionId);
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    const downloadUrl = await getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: `attachment; filename="sermon-${sessionId}.webm"`,
      }),
      { expiresIn: 900 },
    );
    return NextResponse.redirect(downloadUrl);
  } catch (error) {
    if (isR2ObjectNotFound(error)) {
      return NextResponse.json({ error: "No audio recording was found for this sermon." }, { status: 404 });
    }
    console.error("Could not prepare an R2 sermon recording download.", error);
    return NextResponse.json({ error: "We couldn't prepare the audio recording. Please try again." }, { status: 502 });
  }
}
