import { S3ServiceException, S3Client } from "@aws-sdk/client-s3";

let client: S3Client | null = null;
let uploadSigner: S3Client | null = null;

export function isR2Configured() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const endpoint = process.env.R2_ENDPOINT?.trim();
  return Boolean(
    (accountId || endpoint) &&
    process.env.R2_BUCKET_NAME?.trim() &&
    process.env.R2_ACCESS_KEY_ID?.trim() &&
    process.env.R2_SECRET_ACCESS_KEY?.trim(),
  );
}

export function getR2Storage() {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const endpoint = process.env.R2_ENDPOINT?.trim() ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");
  const bucket = process.env.R2_BUCKET_NAME?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("R2 is not configured. Check the server-side R2 environment variables.");
  }

  let endpointUrl: URL;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    throw new Error("R2_ENDPOINT must be a valid HTTPS URL.");
  }
  if (endpointUrl.protocol !== "https:") {
    throw new Error("R2_ENDPOINT must use HTTPS.");
  }

  const clientConfig = {
    region: process.env.R2_REGION?.trim() || "auto",
    endpoint: endpointUrl.toString().replace(/\/$/, ""),
    credentials: { accessKeyId, secretAccessKey },
  };
  client ??= new S3Client(clientConfig);
  uploadSigner ??= new S3Client({
    ...clientConfig,
    requestChecksumCalculation: "WHEN_REQUIRED",
  });

  return { client, uploadSigner, bucket };
}

export function isR2ObjectNotFound(error: unknown) {
  return error instanceof S3ServiceException &&
    (error.$metadata.httpStatusCode === 404 || error.name === "NoSuchKey" || error.name === "NotFound");
}
