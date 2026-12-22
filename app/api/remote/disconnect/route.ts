import { disconnectRemoteDevice } from "@/lib/remote-cloud";
import { getRemoteCredential, readRemoteJson, remoteJsonError, requiredString } from "@/lib/remote-route";

export async function POST(request: Request) {
  try {
    const body = await readRemoteJson(request);
    const result = await disconnectRemoteDevice({
      sessionId: requiredString(body.sessionId, "Session ID"),
      deviceId: requiredString(body.deviceId, "Device ID"),
      deviceKey: getRemoteCredential(request),
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return remoteJsonError(error);
  }
}
