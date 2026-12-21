import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3ServiceException } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/database";
import { getNeonStorage, neonRows } from "@/lib/neon-storage";
import { getR2Storage, isR2Configured, isR2ObjectNotFound } from "@/lib/r2-storage";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maximumRecordingBytes = 250 * 1024 * 1024;

class RecordingTooLargeError extends Error {}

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

async function readRecordingBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("The audio recording body is empty.");

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumRecordingBytes) {
        await reader.cancel();
        throw new RecordingTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) throw new Error("The audio recording body is empty.");
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function POST(request: NextRequest) {
  const sessionId = getSessionId(request);
  const contentType = request.headers.get("content-type");
  if (
    !sessionId ||
    (contentType !== "audio/webm" && contentType !== "audio/webm;codecs=opus")
  ) {
    return NextResponse.json({ error: "A valid session id and WebM audio content type are required." }, { status: 400 });
  }
  if (!await sessionExists(sessionId)) {
    return NextResponse.json({ error: "Sermon session was not found." }, { status: 404 });
  }
  if (!isR2Configured()) {
    return NextResponse.json({ error: "R2 is not configured on the server." }, { status: 503 });
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > maximumRecordingBytes) {
    return NextResponse.json({ error: "The recording exceeds the 250 MB upload limit." }, { status: 413 });
  }

  let body: Uint8Array;
  try {
    body = await readRecordingBody(request);
  } catch (error) {
    if (error instanceof RecordingTooLargeError) {
      return NextResponse.json({ error: "The recording exceeds the 250 MB upload limit." }, { status: 413 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "The audio recording could not be read." }, { status: 400 });
  }

  try {
    const { client, bucket } = getR2Storage();
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: recordingKey(sessionId),
      Body: body,
      ContentLength: body.byteLength,
      ContentType: contentType,
    }));
    return NextResponse.json({ saved: true });
  } catch (error) {
    console.error("Could not upload a sermon recording to R2.", error);
    if (error instanceof S3ServiceException &&
      (error.name === "AccessDenied" || error.$metadata.httpStatusCode === 403)) {
      return NextResponse.json({
        error: "R2 denied this upload. Create an Object Read & Write token scoped to the exact bucket named by R2_BUCKET_NAME, then update the R2 keys on the server.",
      }, { status: 403 });
    }
    return NextResponse.json({
      error: "The app server could not upload the recording to R2. Check the R2 token, bucket, and endpoint.",
    }, { status: 502 });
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
  if (!isR2Configured()) return NextResponse.json({ error: "R2 is not configured on the server." }, { status: 503 });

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
      return NextResponse.json({ error: "No R2 audio recording was found for this sermon." }, { status: 404 });
    }
    console.error("Could not prepare an R2 sermon recording download.", error);
    return NextResponse.json({ error: "Could not prepare the R2 audio download. Check the R2 token and bucket settings." }, { status: 502 });
  }
}
