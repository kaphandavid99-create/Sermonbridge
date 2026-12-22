import { pairRemoteDevice } from "@/lib/remote-cloud";
import { getRemoteSourceIp, readRemoteJson, remoteJsonError, requiredString } from "@/lib/remote-route";

export async function POST(request: Request) {
  try {
    const body = await readRemoteJson(request);
    const device = await pairRemoteDevice({
      sessionId: requiredString(body.sessionId, "Session ID"),
      token: requiredString(body.token, "Pairing token"),
      deviceName: typeof body.deviceName === "string" ? body.deviceName : "Mobile device",
      sourceIp: getRemoteSourceIp(request),
    });
    return Response.json(device, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return remoteJsonError(error);
  }
}
