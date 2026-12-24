import { postRemoteSignal } from "@/lib/remote-cloud";
import { getRemoteCredential, readRemoteJson, remoteJsonError, requiredString } from "@/lib/remote-route";

export async function POST(request: Request) {
  try {
    const body = await readRemoteJson(request);
    const role = body.role;
    const type = body.type;
    if ((role !== "pc" && role !== "phone") || (type !== "offer" && type !== "answer" && type !== "ice")) {
      return Response.json({ error: "The connection could not be completed." }, { status: 400 });
    }
    const result = await postRemoteSignal({
      sessionId: requiredString(body.sessionId, "Session ID"),
      role,
      credential: getRemoteCredential(request),
      deviceId: requiredString(body.deviceId, "Device ID"),
      type,
      value: body.value,
    });
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return remoteJsonError(error);
  }
}
