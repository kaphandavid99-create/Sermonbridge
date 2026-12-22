import { createRemoteSession } from "@/lib/remote-cloud";
import { getRemoteSourceIp, remoteJsonError } from "@/lib/remote-route";

export async function POST(request: Request) {
  try {
    const session = await createRemoteSession(getRemoteSourceIp(request));
    return Response.json(session, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return remoteJsonError(error);
  }
}
