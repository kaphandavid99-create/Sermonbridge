import { postRemoteCommand } from "@/lib/remote-cloud";
import { getRemoteCredential, readRemoteJson, remoteJsonError, requiredString } from "@/lib/remote-route";

export async function POST(request: Request) {
  try {
    const body = await readRemoteJson(request);
    const credential = getRemoteCredential(request);
    const deviceId = typeof body.deviceId === "string" ? body.deviceId : undefined;
    const result = await postRemoteCommand({
      sessionId: requiredString(body.sessionId, "Session ID"),
      command: body.command,
      deviceId,
      ...(deviceId ? { deviceKey: credential } : { pcSecret: credential }),
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return remoteJsonError(error);
  }
}
