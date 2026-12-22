import { authorizeRemoteClient } from "@/lib/remote-cloud";
import { getRemoteCredential, remoteJsonError, requiredString } from "@/lib/remote-route";

export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const role = url.searchParams.get("role");
    if (role !== "pc" && role !== "phone") {
      return Response.json({ error: "Role must be pc or phone." }, { status: 400 });
    }
    const tokenRequest = await authorizeRemoteClient({
      sessionId: requiredString(url.searchParams.get("sessionId"), "Session ID"),
      role,
      credential: getRemoteCredential(request),
      deviceId: url.searchParams.get("deviceId") || undefined,
    });
    return Response.json(tokenRequest, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return remoteJsonError(error);
  }
}
