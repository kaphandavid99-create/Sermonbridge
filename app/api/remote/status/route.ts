import { getRemoteStatus } from "@/lib/remote-cloud";
import { getRemoteCredential, remoteJsonError, requiredString } from "@/lib/remote-route";

export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const roleValue = url.searchParams.get("role");
    if (roleValue !== "pc" && roleValue !== "phone") {
      return Response.json({ error: "Role must be pc or phone." }, { status: 400 });
    }
    const status = await getRemoteStatus({
      sessionId: requiredString(url.searchParams.get("sessionId"), "Session ID"),
      role: roleValue,
      credential: getRemoteCredential(request),
      deviceId: url.searchParams.get("deviceId") || undefined,
    });
    return Response.json(status, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return remoteJsonError(error);
  }
}
