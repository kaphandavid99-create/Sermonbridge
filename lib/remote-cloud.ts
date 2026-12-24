import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  createHttpClient,
  type CapabilityOp,
  type PubSubHttpClient,
} from "@ably/pubsub-server";
import { isRemoteCommand, remoteEventsChannel, remoteSignalChannel } from "@/lib/remote-protocol";
import { getNeonClient, neonRows, type NeonClient } from "@/lib/neon-storage";

const PAIRING_TOKEN_TTL_SECONDS = 5 * 60;
const UNUSED_SESSION_TTL_SECONDS = 10 * 60;
const ACTIVE_SESSION_TTL_SECONDS = 12 * 60 * 60;
const ABLY_TOKEN_TTL_MS = 5 * 60 * 1000;
const MAX_REQUEST_BYTES = 32 * 1024;

type Session = {
  id: string;
  pcSecretHash: string;
  createdAt: number;
  expiresAt: number;
  closed: boolean;
  state: Record<string, unknown>;
};

export type RemoteDevice = {
  id: string;
  name: string;
  status: "awaiting_approval" | "connected" | "disconnected";
  connectedAt: number | null;
  createdAt: number;
  keyHash: string;
};

export class RemoteHttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

let ablyClient: PubSubHttpClient | null = null;

async function getSql(): Promise<NeonClient> {
  try {
    return await getNeonClient();
  } catch (error) {
    console.error("Could not initialize Neon for remote pairing.", error);
    throw new RemoteHttpError("Remote pairing storage is temporarily unavailable.", 503);
  }
}

function getAbly() {
  if (ablyClient) return ablyClient;
  const key = process.env.ABLY_API_KEY;
  if (!key) throw new RemoteHttpError("Remote pairing requires ABLY_API_KEY.", 503);
  ablyClient = createHttpClient({ key });
  return ablyClient;
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function secretsMatch(expectedHash: string, supplied: string) {
  const expected = Buffer.from(expectedHash, "hex");
  const actual = Buffer.from(hash(supplied), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

type SessionRow = {
  session_id: string;
  pc_secret_hash: string;
  created_at: number | string;
  expires_at: number | string;
  closed: boolean;
  state: unknown;
};

type DeviceRow = {
  session_id: string;
  device_id: string;
  key_hash: string;
  name: string;
  status: RemoteDevice["status"];
  connected_at: number | string | null;
  created_at: number | string;
};

function mapSession(row: SessionRow): Session {
  const parsedState = typeof row.state === "string" ? JSON.parse(row.state) as unknown : row.state;
  if (!parsedState || typeof parsedState !== "object" || Array.isArray(parsedState)) {
    throw new RemoteHttpError("Remote session data is invalid.", 500);
  }
  return {
    id: row.session_id,
    pcSecretHash: row.pc_secret_hash,
    createdAt: Number(row.created_at),
    expiresAt: Number(row.expires_at),
    closed: row.closed,
    state: parsedState as Record<string, unknown>,
  };
}

function mapDevice(row: DeviceRow): RemoteDevice {
  return {
    id: row.device_id,
    keyHash: row.key_hash,
    name: row.name,
    status: row.status,
    connectedAt: row.connected_at === null ? null : Number(row.connected_at),
    createdAt: Number(row.created_at),
  };
}

async function consumeRateLimit(
  sql: NeonClient,
  scope: string,
  subject: string,
  limit: number,
  windowMs: number,
) {
  const now = Date.now();
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const expiresAt = windowStart + windowMs * 2;
  const rows = neonRows<{ request_count: number }>(await sql`
    WITH expired AS (
      DELETE FROM sermonbridge_remote_rate_limits
      WHERE expires_at <= ${now}
      RETURNING 1
    )
    INSERT INTO sermonbridge_remote_rate_limits
      (scope, subject_hash, window_start, request_count, expires_at)
    VALUES (${scope}, ${hash(subject)}, ${windowStart}, 1, ${expiresAt})
    ON CONFLICT (scope, subject_hash, window_start) DO UPDATE SET
      request_count = sermonbridge_remote_rate_limits.request_count + 1,
      expires_at = EXCLUDED.expires_at
    RETURNING request_count
  `);
  return Number(rows[0]?.request_count ?? limit + 1) <= limit;
}

async function cleanupExpiredPairingData(sql: NeonClient, now: number) {
  await sql`DELETE FROM sermonbridge_remote_sessions WHERE expires_at <= ${now}`;
  await sql`DELETE FROM sermonbridge_remote_pairing_tokens WHERE expires_at <= ${now}`;
}

async function readSession(id: string) {
  const sql = await getSql();
  const rows = neonRows<SessionRow>(await sql`
    SELECT session_id, pc_secret_hash, created_at, expires_at, closed, state
    FROM sermonbridge_remote_sessions
    WHERE session_id = ${id} AND closed = FALSE AND expires_at > ${Date.now()}
  `);
  return rows[0] ? mapSession(rows[0]) : null;
}

async function readDevice(sessionId: string, id: string) {
  const sql = await getSql();
  const rows = neonRows<DeviceRow>(await sql`
    SELECT session_id, device_id, key_hash, name, status, connected_at, created_at
    FROM sermonbridge_remote_devices
    WHERE session_id = ${sessionId} AND device_id = ${id}
  `);
  return rows[0] ? mapDevice(rows[0]) : null;
}

async function listDevices(sessionId: string) {
  const sql = await getSql();
  const rows = neonRows<DeviceRow>(await sql`
    SELECT session_id, device_id, key_hash, name, status, connected_at, created_at
    FROM sermonbridge_remote_devices
    WHERE session_id = ${sessionId}
    ORDER BY created_at, device_id
  `);
  return rows
    .map(mapDevice)
    .map((device) => ({
      id: device.id,
      name: device.name,
      status: device.status,
      connectedAt: device.connectedAt,
      createdAt: device.createdAt,
    }));
}

async function publish(sessionId: string, name: string, data: unknown) {
  await getAbly().channels.get(remoteEventsChannel(sessionId)).publish(name, data);
}

async function publishDevices(sessionId: string) {
  const devices = await listDevices(sessionId);
  await publish(sessionId, "remote:devices", devices);
  return devices;
}

export function readBearer(request: Request) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_-]{32,})$/.exec(authorization);
  return match?.[1] ?? null;
}

export async function createRemoteSession(sourceIp: string) {
  const sql = await getSql();
  if (!(await consumeRateLimit(sql, "session", sourceIp, 5, 60_000))) {
    throw new RemoteHttpError("Too many pairing sessions. Try again later.", 429);
  }
  const now = Date.now();
  await cleanupExpiredPairingData(sql, now);
  const id = randomUUID();
  const pairingToken = randomBytes(32).toString("base64url");
  const pcSecret = randomBytes(32).toString("base64url");
  const session: Session = {
    id,
    pcSecretHash: hash(pcSecret),
    createdAt: now,
    expiresAt: now + UNUSED_SESSION_TTL_SECONDS * 1000,
    closed: false,
    state: {},
  };
  const created = neonRows<{ session_id: string }>(await sql`
    WITH new_session AS (
      INSERT INTO sermonbridge_remote_sessions
        (session_id, pc_secret_hash, created_at, expires_at, closed)
      VALUES (${session.id}, ${session.pcSecretHash}, ${session.createdAt}, ${session.expiresAt}, FALSE)
      RETURNING session_id
    )
    INSERT INTO sermonbridge_remote_pairing_tokens (token_hash, session_id, expires_at)
    SELECT ${hash(pairingToken)}, session_id, ${now + PAIRING_TOKEN_TTL_SECONDS * 1000}
    FROM new_session
    RETURNING session_id
  `);
  if (!created.length) throw new RemoteHttpError("Could not create a pairing session.", 503);
  return { sessionId: id, pairingToken, pcSecret, expiresAt: session.expiresAt };
}

export async function createAdditionalPairingToken(sessionId: string, pcSecret: string) {
  const session = await requirePc(sessionId, pcSecret);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + PAIRING_TOKEN_TTL_SECONDS * 1000;
  const sql = await getSql();
  await sql`
    INSERT INTO sermonbridge_remote_pairing_tokens (token_hash, session_id, expires_at)
    VALUES (${hash(token)}, ${session.id}, ${expiresAt})
  `;
  return { pairingToken: token, expiresAt };
}

export async function pairRemoteDevice(input: {
  sessionId: string;
  token: string;
  deviceName: string;
  sourceIp: string;
}) {
  const sql = await getSql();
  if (!(await consumeRateLimit(sql, "pair", input.sourceIp, 10, 60_000))) {
    throw new RemoteHttpError("Too many pairing requests. Try again later.", 429);
  }
  const now = Date.now();
  const consumed = neonRows<{ session_id: string }>(await sql`
    DELETE FROM sermonbridge_remote_pairing_tokens
    WHERE token_hash = ${hash(input.token)} AND expires_at > ${now}
    RETURNING session_id
  `);
  if (!consumed[0] || consumed[0].session_id !== input.sessionId) {
    throw new RemoteHttpError("Invalid, expired, or already-used pairing token.", 400);
  }
  const session = await readSession(input.sessionId);
  if (!session) throw new RemoteHttpError("Pairing session has expired.", 410);
  const deviceId = randomUUID();
  const deviceKey = randomBytes(32).toString("base64url");
  const device: RemoteDevice = {
    id: deviceId,
    keyHash: hash(deviceKey),
    name: input.deviceName.trim().slice(0, 60) || "Mobile device",
    status: "awaiting_approval",
    connectedAt: null,
    createdAt: now,
  };
  const expiresAt = now + ACTIVE_SESSION_TTL_SECONDS * 1000;
  const inserted = neonRows<{ device_id: string }>(await sql`
    WITH active_session AS (
      UPDATE sermonbridge_remote_sessions
      SET expires_at = ${expiresAt}
      WHERE session_id = ${session.id} AND closed = FALSE AND expires_at > ${now}
      RETURNING session_id
    )
    INSERT INTO sermonbridge_remote_devices
      (session_id, device_id, key_hash, name, status, connected_at, created_at)
    SELECT session_id, ${deviceId}, ${device.keyHash}, ${device.name}, ${device.status}, NULL, ${device.createdAt}
    FROM active_session
    RETURNING device_id
  `);
  if (!inserted.length) throw new RemoteHttpError("Pairing session has expired.", 410);
  const devices = await publishDevices(session.id);
  return { sessionId: session.id, deviceId, deviceKey, status: device.status, devices };
}

async function requirePc(sessionId: string, pcSecret: string) {
  const session = await readSession(sessionId);
  if (!session || !secretsMatch(session.pcSecretHash, pcSecret)) {
    throw new RemoteHttpError("Invalid or expired PC session credentials.", 401);
  }
  return session;
}

async function requireDevice(sessionId: string, id: string, secret: string, allowPending = false) {
  const session = await readSession(sessionId);
  const device = await readDevice(sessionId, id);
  if (!session || !device || !secretsMatch(device.keyHash, secret)) {
    throw new RemoteHttpError("Invalid or expired mobile device credentials.", 401);
  }
  if (device.status !== "connected" && !(allowPending && device.status === "awaiting_approval")) {
    throw new RemoteHttpError("This device is not approved or has been disconnected.", 403);
  }
  return { session, device };
}

export async function getRemoteStatus(input: {
  sessionId: string;
  role: "pc" | "phone";
  credential: string;
  deviceId?: string;
}) {
  const session = await readSession(input.sessionId);
  if (!session) throw new RemoteHttpError("Pairing session not found or expired.", 404);
  let phoneDevice: RemoteDevice | null = null;
  if (input.role === "pc") {
    if (!secretsMatch(session.pcSecretHash, input.credential)) {
      throw new RemoteHttpError("Invalid or expired PC session credentials.", 401);
    }
  } else if (!input.deviceId) throw new RemoteHttpError("Device identifier is required.", 400);
  else {
    phoneDevice = await readDevice(input.sessionId, input.deviceId);
    if (!phoneDevice || !secretsMatch(phoneDevice.keyHash, input.credential)) {
      throw new RemoteHttpError("Invalid or expired mobile device credentials.", 401);
    }
    if (phoneDevice.status !== "connected" && phoneDevice.status !== "awaiting_approval") {
      throw new RemoteHttpError("This device is not approved or has been disconnected.", 403);
    }
  }

  return {
    status: "active",
    expiresAt: session.expiresAt,
    devices: input.role === "pc"
      ? await listDevices(session.id)
      : phoneDevice
        ? [{ id: phoneDevice.id, name: phoneDevice.name, status: phoneDevice.status, connectedAt: phoneDevice.connectedAt, createdAt: phoneDevice.createdAt }]
        : [],
    state: input.role === "pc" ? session.state : {},
  };
}

export async function performPcAction(input: {
  sessionId: string;
  pcSecret: string;
  action: string;
  deviceId?: string;
}) {
  const session = await requirePc(input.sessionId, input.pcSecret);
  const sql = await getSql();
  let devices: Array<Omit<RemoteDevice, "keyHash">>;

  if (input.action === "new-pairing-token") {
    const pairing = await createAdditionalPairingToken(session.id, input.pcSecret);
    return { ...pairing, devices: await listDevices(session.id) };
  }
  if (input.action === "approve" || input.action === "disconnect-device") {
    if (!input.deviceId) throw new RemoteHttpError("Device identifier is required.", 400);
    const now = Date.now();
    const updated = neonRows<{ device_id: string }>(await sql`
      UPDATE sermonbridge_remote_devices
      SET status = ${input.action === "approve" ? "connected" : "disconnected"},
          connected_at = CASE WHEN ${input.action === "approve"} THEN ${now} ELSE connected_at END
      WHERE session_id = ${session.id} AND device_id = ${input.deviceId}
      RETURNING device_id
    `);
    if (!updated.length) throw new RemoteHttpError("Device not found.", 404);
    await publish(session.id, input.action === "approve" ? "remote:approved" : "remote:disconnected", {
      deviceId: input.deviceId,
    });
    devices = await publishDevices(session.id);
    return { devices };
  }
  if (input.action === "disconnect-all") {
    await sql`
      UPDATE sermonbridge_remote_devices
      SET status = 'disconnected'
      WHERE session_id = ${session.id}
    `;
    await publish(session.id, "remote:disconnected", { all: true });
    devices = await publishDevices(session.id);
    return { devices };
  }
  if (input.action === "delete-device") {
    if (!input.deviceId) throw new RemoteHttpError("Device identifier is required.", 400);
    const deleted = neonRows<{ device_id: string }>(await sql`
      DELETE FROM sermonbridge_remote_devices
      WHERE session_id = ${session.id} AND device_id = ${input.deviceId}
      RETURNING device_id
    `);
    if (!deleted.length) throw new RemoteHttpError("Device not found.", 404);
    devices = await listDevices(session.id);
    await publish(session.id, "remote:devices", devices);
    return { devices };
  }
  if (input.action === "close") {
    await sql`
      UPDATE sermonbridge_remote_sessions
      SET closed = TRUE, expires_at = ${Date.now() + 60_000}
      WHERE session_id = ${session.id}
    `;
    await publish(session.id, "remote:closed", {});
    return { devices: await listDevices(session.id) };
  }
  throw new RemoteHttpError("Unsupported PC action.", 400);
}

export async function disconnectRemoteDevice(input: {
  sessionId: string;
  deviceId: string;
  deviceKey: string;
}) {
  const { session, device } = await requireDevice(input.sessionId, input.deviceId, input.deviceKey, true);
  const sql = await getSql();
  await sql`
    UPDATE sermonbridge_remote_devices
    SET status = 'disconnected'
    WHERE session_id = ${session.id} AND device_id = ${device.id}
  `;
  await publish(session.id, "remote:disconnected", { deviceId: device.id });
  return { devices: await publishDevices(session.id) };
}

export async function authorizeRemoteClient(input: {
  sessionId: string;
  role: "pc" | "phone";
  credential: string;
  deviceId?: string;
}) {
  const session = await readSession(input.sessionId);
  if (!session) throw new RemoteHttpError("Pairing session not found or expired.", 404);
  let clientId: string;
  const capability: Record<string, CapabilityOp[]> = {
    [remoteEventsChannel(session.id)]: ["subscribe"],
  };
  if (input.role === "pc") {
    await requirePc(session.id, input.credential);
    clientId = `sermonbridge-pc-${session.id}`;
    const devices = await listDevices(session.id);
    for (const device of devices) {
      capability[remoteSignalChannel(session.id, device.id)] = ["subscribe"];
    }
  } else {
    if (!input.deviceId) throw new RemoteHttpError("Device identifier is required.", 400);
    await requireDevice(session.id, input.deviceId, input.credential);
    clientId = `sermonbridge-phone-${input.deviceId}`;
    capability[remoteSignalChannel(session.id, input.deviceId)] = ["subscribe"];
  }
  return getAbly().auth.createTokenRequest({
    clientId,
    capability,
    ttl: ABLY_TOKEN_TTL_MS,
  });
}

export async function getRemoteIceServers(input: {
  sessionId: string;
  role: "pc" | "phone";
  credential: string;
  deviceId?: string;
}) {
  if (input.role === "pc") {
    await requirePc(input.sessionId, input.credential);
  } else {
    if (!input.deviceId) throw new RemoteHttpError("Device identifier is required.", 400);
    await requireDevice(input.sessionId, input.deviceId, input.credential);
  }

  const iceServers: Array<{ urls: string; username?: string; credential?: string }> = [
    { urls: process.env.REMOTE_STUN_URL || "stun:stun.l.google.com:19302" },
  ];
  const turnUrl = process.env.TURN_URL;
  const turnUsername = process.env.TURN_USERNAME;
  const turnCredential = process.env.TURN_CREDENTIAL;
  const hasTurnSettings = [turnUrl, turnUsername, turnCredential].some(Boolean);
  if (hasTurnSettings && !(turnUrl && turnUsername && turnCredential)) {
    throw new RemoteHttpError("Configure TURN_URL, TURN_USERNAME, and TURN_CREDENTIAL together.", 503);
  }
  if (turnUrl && turnUsername && turnCredential) {
    iceServers.push({ urls: turnUrl, username: turnUsername, credential: turnCredential });
  }
  return { iceServers };
}

export async function postRemoteCommand(input: {
  sessionId: string;
  command: unknown;
  pcSecret?: string;
  deviceId?: string;
  deviceKey?: string;
}) {
  let session: Session;
  let actorId = "pc";
  if (input.pcSecret) {
    session = await requirePc(input.sessionId, input.pcSecret);
  } else if (input.deviceId && input.deviceKey) {
    const device = await requireDevice(input.sessionId, input.deviceId, input.deviceKey);
    session = device.session;
    actorId = device.device.id;
  } else {
    throw new RemoteHttpError("Remote credentials are required.", 401);
  }
  if (!isRemoteCommand(input.command) || JSON.stringify(input.command).length > MAX_REQUEST_BYTES) {
    throw new RemoteHttpError("Invalid remote command.", 400);
  }
  const sql = await getSql();
  if (!(await consumeRateLimit(sql, "command", `${session.id}:${actorId}`, 30, 1_000))) {
    throw new RemoteHttpError("Too many remote commands.", 429);
  }
  const command = input.command;
  await sql`
    UPDATE sermonbridge_remote_sessions
    SET state = jsonb_set(state, ARRAY[${command.type}]::text[], ${JSON.stringify(command.payload ?? null)}::jsonb, TRUE)
    WHERE session_id = ${session.id}
  `;
  await publish(session.id, "remote:command", { ...command, deviceId: actorId, sequence: Date.now() });
  return { accepted: true };
}

export async function postRemoteSignal(input: {
  sessionId: string;
  role: "pc" | "phone";
  credential: string;
  deviceId: string;
  type: "offer" | "answer" | "ice";
  value: unknown;
}) {
  const session = await readSession(input.sessionId);
  if (!session) throw new RemoteHttpError("Pairing session not found or expired.", 404);
  const device = await readDevice(session.id, input.deviceId);
  if (!device || device.status !== "connected") throw new RemoteHttpError("Device is not connected.", 403);
  if (input.role === "pc") {
    await requirePc(session.id, input.credential);
    if (input.type === "offer") throw new RemoteHttpError("PC cannot send microphone offers.", 400);
  } else {
    await requireDevice(session.id, input.deviceId, input.credential);
    if (input.type === "answer") throw new RemoteHttpError("Phone cannot send microphone answers.", 400);
  }
  if (!input.value || typeof input.value !== "object" || JSON.stringify(input.value).length > 12_000) {
    throw new RemoteHttpError("Invalid WebRTC signal.", 400);
  }
  await getAbly().channels.get(remoteSignalChannel(session.id, device.id)).publish("webrtc:signal", {
    role: input.role,
    deviceId: device.id,
    type: input.type,
    value: input.value,
  });
  return { accepted: true };
}
