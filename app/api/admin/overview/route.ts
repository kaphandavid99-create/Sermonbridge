import { HeadBucketCommand } from "@aws-sdk/client-s3";
import { getDatabase } from "@/lib/database";
import { requireSuperAdmin } from "@/lib/auth";
import { getR2Storage, isR2Configured } from "@/lib/r2-storage";

export async function GET() {
  const denied = await requireSuperAdmin();
  if (denied) return denied;

  const db = getDatabase();
  const sessionCount = (db.prepare("SELECT COUNT(*) AS count FROM sermon_sessions").get() as { count: number }).count;
  let r2Reachable = false;
  if (isR2Configured()) {
    try {
      const { client, bucket } = getR2Storage();
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
      r2Reachable = true;
    } catch (error) {
      console.error("Could not check R2 from the super-admin dashboard.", error);
    }
  }

  return Response.json({
    sessionCount,
    storage: {
      configured: isR2Configured(),
      reachable: r2Reachable,
    },
    providers: {
      translation: Boolean(process.env.DEEPL_API_KEY || process.env.GOOGLE_TRANSLATE_API_KEY),
      speechRecognition: Boolean(process.env.DEEPGRAM_API_KEY),
      cloudDatabase: Boolean(process.env.NEON_DATABASE_URL),
    },
  }, { headers: { "Cache-Control": "private, no-store" } });
}
