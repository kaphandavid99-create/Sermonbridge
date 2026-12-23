import { authorizeRemoteClient, readBearer } from "@/lib/remote-cloud";
import { remoteJsonError, requiredString } from "@/lib/remote-route";

export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const role = url.searchParams.get("role");
    if (role !== "pc" && role !== "phone") {
      return Response.json({ error: "Role must be pc or phone." }, { status: 400 });
    }
    const sessionId = requiredString(url.searchParams.get("sessionId"), "Session ID");
    const credential = readBearer(request) ??
      requiredString(url.searchParams.get("credential"), "Remote authorization");
    const deviceId = url.searchParams.get("deviceId");
    const tokenRequest = await authorizeRemoteClient({
      sessionId,
      role,
      credential,
      deviceId: deviceId || undefined,
    });
    return Response.json(tokenRequest, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return remoteJsonError(error);
  }
}
