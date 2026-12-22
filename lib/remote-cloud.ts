import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import {
  createHttpClient,
  type CapabilityOp,
  type PubSubHttpClient,
} from "@ably/pubsub-server";
import { isRemoteCommand, remoteEventsChannel, remoteSignalChannel } from "@/lib/remote-protocol";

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

let redisClient: Redis | null = null;
let ablyClient: PubSubHttpClient | null = null;
let sessionLimiter: Ratelimit | null = null;
let pairingLimiter: Ratelimit | null = null;
let commandLimiter: Ratelimit | null = null;

function getRedis() {
  if (redisClient) return redisClient;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new RemoteHttpError("Remote pairing requires Upstash Redis environment variables.", 503);
  redisClient = new Redis({ url, token });
  return redisClient;
}

function getAbly() {
  if (ablyClient) return ablyClient;
  const key = process.env.ABLY_API_KEY;
  if (!key) throw new RemoteHttpError("Remote pairing requires ABLY_API_KEY.", 503);
  ablyClient = createHttpClient({ key });
  return ablyClient;
}

function getPairingLimiter() {
  if (!pairingLimiter) {
    pairingLimiter = new Ratelimit({
      redis: getRedis(),
      limiter: Ratelimit.slidingWindow(10, "1 m"),
      prefix: "sermonbridge:remote:pair-limit",
    });
  }
  return pairingLimiter;
}

function getSessionLimiter() {
  if (!sessionLimiter) {
    sessionLimiter = new Ratelimit({
      redis: getRedis(),
      limiter: Ratelimit.slidingWindow(5, "1 m"),
      prefix: "sermonbridge:remote:session-limit",
    });
  }
  return sessionLimiter;
}

function getCommandLimiter() {
  if (!commandLimiter) {
    commandLimiter = new Ratelimit({
      redis: getRedis(),
      limiter: Ratelimit.slidingWindow(30, "1 s"),
      prefix: "sermonbridge:remote:command-limit",
    });
  }
  return commandLimiter;
}

const sessionKey = (id: string) => `sermonbridge:remote:session:${id}`;
const devicesKey = (id: string) => `sermonbridge:remote:devices:${id}`;
const deviceKey = (sessionId: string, id: string) => `sermonbridge:remote:device:${sessionId}:${id}`;
const stateKey = (id: string) => `sermonbridge:remote:state:${id}`;
const pairingKey = (token: string) => `sermonbridge:remote:pair:${hash(token)}`;

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function secretsMatch(expectedHash: string, supplied: string) {
  const expected = Buffer.from(expectedHash, "hex");
  const actual = Buffer.from(hash(supplied), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function parseRedisJson(value: unknown) {
  if (!value) return null;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch (error) {
    console.error("Could not parse JSON data from Redis.", error);
    throw new RemoteHttpError("Remote data is invalid.", 500);
  }
}

function parseSession(value: unknown) {
  const parsed = parseRedisJson(value);
  if (!parsed) return null;
  if (
    typeof parsed !== "object" ||
    !("id" in parsed) ||
    !("pcSecretHash" in parsed) ||
    !("expiresAt" in parsed)
  ) {
    throw new RemoteHttpError("Remote session data is invalid.", 500);
  }
  return parsed as Session;
}

async function readSession(id: string) {
  const redis = getRedis();
  const session = parseSession(await redis.get<unknown>(sessionKey(id)));
  if (!session) return null;
  if (session.closed || session.expiresAt <= Date.now()) {
    await redis.del(sessionKey(id));
    return null;
  }
  return session;
}

async function saveSession(session: Session, ttlSeconds: number) {
  await getRedis().set(sessionKey(session.id), JSON.stringify(session), { ex: ttlSeconds });
}

async function readDevice(sessionId: string, id: string) {
  const value = await getRedis().get<unknown>(deviceKey(sessionId, id));
  if (!value) return null;
  try {
    const device = parseRedisJson(value);
    if (!device || typeof device !== "object") {
      throw new Error("Device JSON is not an object.");
    }
    return device as RemoteDevice;
  } catch (error) {
    console.error("Could not parse remote device from Redis.", error);
    throw new RemoteHttpError("Remote device data is invalid.", 500);
  }
}

async function listDevices(sessionId: string) {
  const redis = getRedis();
  const ids = await redis.smembers<string[]>(devicesKey(sessionId));
  const devices = await Promise.all(ids.map((id) => readDevice(sessionId, id)));
  return devices
    .filter((device): device is RemoteDevice => Boolean(device))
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
  const rate = await getSessionLimiter().limit(sourceIp);
  if (!rate.success) throw new RemoteHttpError("Too many pairing sessions. Try again later.", 429);
  const redis = getRedis();
  const id = randomUUID();
  const pairingToken = randomBytes(32).toString("base64url");
  const pcSecret = randomBytes(32).toString("base64url");
  const now = Date.now();
  const session: Session = {
    id,
    pcSecretHash: hash(pcSecret),
    createdAt: now,
    expiresAt: now + UNUSED_SESSION_TTL_SECONDS * 1000,
    closed: false,
  };
  await redis.set(pairingKey(pairingToken), id, { ex: PAIRING_TOKEN_TTL_SECONDS });
  await saveSession(session, UNUSED_SESSION_TTL_SECONDS);
  return { sessionId: id, pairingToken, pcSecret, expiresAt: session.expiresAt };
}

export async function createAdditionalPairingToken(sessionId: string, pcSecret: string) {
  const session = await requirePc(sessionId, pcSecret);
  const token = randomBytes(32).toString("base64url");
  await getRedis().set(pairingKey(token), session.id, { ex: PAIRING_TOKEN_TTL_SECONDS });
  return { pairingToken: token, expiresAt: Date.now() + PAIRING_TOKEN_TTL_SECONDS * 1000 };
}

export async function pairRemoteDevice(input: {
  sessionId: string;
  token: string;
  deviceName: string;
  sourceIp: string;
}) {
  const rate = await getPairingLimiter().limit(input.sourceIp);
  if (!rate.success) throw new RemoteHttpError("Too many pairing requests. Try again later.", 429);
  const redis = getRedis();
  const consumedSessionId = await redis.getdel<string>(pairingKey(input.token));
  if (!consumedSessionId || consumedSessionId !== input.sessionId) {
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
    createdAt: Date.now(),
  };
  session.expiresAt = Date.now() + ACTIVE_SESSION_TTL_SECONDS * 1000;
  await saveSession(session, ACTIVE_SESSION_TTL_SECONDS);
  await redis.set(deviceKeyValue(session.id, deviceId), JSON.stringify(device), { ex: ACTIVE_SESSION_TTL_SECONDS });
  await redis.sadd(devicesKey(session.id), deviceId);
  await redis.expire(devicesKey(session.id), ACTIVE_SESSION_TTL_SECONDS);
  const devices = await publishDevices(session.id);
  return { sessionId: session.id, deviceId, deviceKey, status: device.status, devices };
}

function deviceKeyValue(sessionId: string, id: string) {
  return deviceKey(sessionId, id);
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
  if (input.role === "pc") await requirePc(input.sessionId, input.credential);
  else if (!input.deviceId) throw new RemoteHttpError("Device identifier is required.", 400);
  else {
    const authorized = await requireDevice(input.sessionId, input.deviceId, input.credential, true);
    phoneDevice = authorized.device;
  }

  const redis = getRedis();
  const rawState = await redis.hgetall<Record<string, unknown>>(stateKey(session.id));
  const state: Record<string, unknown> = {};
  for (const [type, payload] of Object.entries(rawState || {})) {
    try {
      state[type] = parseRedisJson(payload);
    } catch (error) {
      console.error("Could not parse a stored remote projection state value.", error);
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
    state: input.role === "pc" ? state : {},
  };
}

export async function performPcAction(input: {
  sessionId: string;
  pcSecret: string;
  action: string;
  deviceId?: string;
}) {
  const session = await requirePc(input.sessionId, input.pcSecret);
  const redis = getRedis();
  let devices: Array<Omit<RemoteDevice, "keyHash">>;

  if (input.action === "new-pairing-token") {
    const pairing = await createAdditionalPairingToken(session.id, input.pcSecret);
    return { ...pairing, devices: await listDevices(session.id) };
  }
  if (input.action === "approve" || input.action === "disconnect-device") {
    if (!input.deviceId) throw new RemoteHttpError("Device identifier is required.", 400);
    const device = await readDevice(session.id, input.deviceId);
    if (!device) throw new RemoteHttpError("Device not found.", 404);
    device.status = input.action === "approve" ? "connected" : "disconnected";
    if (input.action === "approve") device.connectedAt = Date.now();
    await redis.set(deviceKeyValue(session.id, device.id), JSON.stringify(device), { ex: ACTIVE_SESSION_TTL_SECONDS });
    await publish(session.id, input.action === "approve" ? "remote:approved" : "remote:disconnected", {
      deviceId: device.id,
    });
    devices = await publishDevices(session.id);
    return { devices };
  }
  if (input.action === "disconnect-all") {
    const ids = await redis.smembers<string[]>(devicesKey(session.id));
    await Promise.all(ids.map(async (id) => {
      const device = await readDevice(session.id, id);
      if (!device) return;
      device.status = "disconnected";
      await redis.set(deviceKeyValue(session.id, id), JSON.stringify(device), { ex: ACTIVE_SESSION_TTL_SECONDS });
    }));
    await publish(session.id, "remote:disconnected", { all: true });
    devices = await publishDevices(session.id);
    return { devices };
  }
  if (input.action === "delete-device") {
    if (!input.deviceId) throw new RemoteHttpError("Device identifier is required.", 400);
    const device = await readDevice(session.id, input.deviceId);
    if (!device) throw new RemoteHttpError("Device not found.", 404);
    await Promise.all([
      redis.del(deviceKeyValue(session.id, device.id)),
      redis.srem(devicesKey(session.id), device.id),
    ]);
    await publish(session.id, "remote:devices", await listDevices(session.id));
    return { devices: await listDevices(session.id) };
  }
  if (input.action === "close") {
    session.closed = true;
    session.expiresAt = Date.now();
    await saveSession(session, 60);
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
  device.status = "disconnected";
  await getRedis().set(deviceKeyValue(session.id, device.id), JSON.stringify(device), { ex: ACTIVE_SESSION_TTL_SECONDS });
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
  const rate = await getCommandLimiter().limit(`${session.id}:${actorId}`);
  if (!rate.success) throw new RemoteHttpError("Too many remote commands.", 429);
  const command = input.command;
  const redis = getRedis();
  await redis.hset(stateKey(session.id), { [command.type]: JSON.stringify(command.payload ?? null) });
  await redis.expire(stateKey(session.id), ACTIVE_SESSION_TTL_SECONDS);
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
