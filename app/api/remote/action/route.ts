import { performPcAction } from "@/lib/remote-cloud";
import { getRemoteCredential, readRemoteJson, remoteJsonError, requiredString } from "@/lib/remote-route";

export async function POST(request: Request) {
  try {
    const body = await readRemoteJson(request);
    const result = await performPcAction({
      sessionId: requiredString(body.sessionId, "Session ID"),
      pcSecret: getRemoteCredential(request),
      action: requiredString(body.action, "Action"),
      deviceId: typeof body.deviceId === "string" ? body.deviceId : undefined,
    });
    return Response.json({
      ...result,
      pairBaseUrl: new URL(request.url).origin,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return remoteJsonError(error);
  }
}
