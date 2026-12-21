import { getSuperAdminAccess } from "@/lib/auth";

export async function GET() {
  const access = await getSuperAdminAccess();
  if (access !== "authorized") {
    const status = access === "unconfigured" ? 503 : access === "forbidden" ? 403 : 401;
    return Response.json({ isAdmin: false }, { status });
  }
  return Response.json({ isAdmin: true });
}
