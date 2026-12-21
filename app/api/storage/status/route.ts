import { HeadBucketCommand } from "@aws-sdk/client-s3";
import { NextResponse } from "next/server";
import { getR2Storage, isR2Configured } from "@/lib/r2-storage";

export async function GET() {
  const checkedAt = new Date().toISOString();
  if (!isR2Configured()) {
    return NextResponse.json(
      { configured: false, reachable: false, checkedAt },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  try {
    const { client, bucket } = getR2Storage();
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return NextResponse.json(
      { configured: true, reachable: true, checkedAt },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Could not verify the R2 bucket connection.", error);
    return NextResponse.json(
      { configured: true, reachable: false, checkedAt },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
