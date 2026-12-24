import http from "node:http";
import os from "node:os";
import next from "next";
import { Server as SocketServer } from "socket.io";
import { RemotePairingService } from "./lib/remote-pairing.mjs";
import { isRemoteSongCommand } from "./lib/remote-song-command.mjs";

const dev = process.env.NODE_ENV !== "production" && process.env.npm_lifecycle_event !== "start";
const hostname = process.env.HOSTNAME || "0.0.0.0";
const port = Number(process.env.PORT || 3000);
const pairing = new RemotePairingService();
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

const allowedCommands = new Set([
  "scripture",
  "scripture-scroll",
  "scripture-position",
  "session-start",
  "clear-translations",
  "translation",
  "layout",
  "media",
  "clear-media",
  "song",
  "song-slide",
  "song-speech",
  "clear-song",
  "theme",
  "typography",
  "fullscreen",
]);

const pairingRequests = new Map();
const commandWindows = new Map();

function getLanPairBaseUrl(req) {
  const requestUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const requestHost = requestUrl.hostname;
  if (requestHost !== "localhost" && requestHost !== "127.0.0.1" && requestHost !== "::1") {
    return `${requestUrl.protocol}//${requestUrl.host}`;
  }

  const interfaces = os.networkInterfaces();
  const lanAddress = Object.values(interfaces)
    .flat()
    .find((address) => address && address.family === "IPv4" && !address.internal)?.address;
  return lanAddress
    ? `http://${lanAddress}:${port}`
    : requestUrl.origin;
}

function isRateLimited(map, key, limit, windowMs) {
  const now = Date.now();
  const entry = map.get(key) || { count: 0, resetAt: now + windowMs };
  if (entry.resetAt <= now) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  map.set(key, entry);
  return entry.count > limit;
}

function validRemoteCommand(command) {
  if (!command || typeof command !== "object" || typeof command.type !== "string") return false;
  if (!allowedCommands.has(command.type)) return false;
  if (JSON.stringify(command).length > 32_768) return false;
  const payload = command.payload;
  switch (command.type) {
    case "scripture":
      return Boolean(payload && typeof payload === "object");
    case "scripture-scroll":
      return ["up", "down", "top", "bottom"].includes(payload);
    case "scripture-position":
      return typeof payload === "number" && Number.isFinite(payload) && payload >= 0 && payload <= 1;
    case "session-start":
      return typeof payload === "string";
    case "translation":
      return typeof payload === "string" && payload.length <= 20_000;
    case "layout":
      return ["sermon", "scripture", "both", "original"].includes(payload);
    case "media":
      return typeof payload === "string";
    case "clear-media":
    case "clear-translations":
    case "fullscreen":
      return payload === undefined || typeof payload === "boolean";
    case "song":
    case "song-slide":
    case "song-speech":
    case "clear-song":
      return isRemoteSongCommand(command);
    case "theme":
      return typeof payload === "string";
    case "typography":
      return Boolean(payload && typeof payload === "object");
    default:
      return false;
  }
}

function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(value));
}

async function readJson(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  if (body.length > 32_768) throw new Error("Request body too large");
  return body ? JSON.parse(body) : {};
}

await app.prepare();
const useHostedRemote = Boolean(process.env.VERCEL) || process.env.NEXT_PUBLIC_REMOTE_PROVIDER === "ably";

const httpServer = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (!useHostedRemote && req.method === "POST" && url.pathname === "/api/remote/session") {
      const created = pairing.createSession();
      return sendJson(res, 201, {
        sessionId: created.sessionId,
        pairingToken: created.pairingToken,
        pcSecret: created.pcSecret,
        expiresAt: created.expiresAt,
        pairBaseUrl: getLanPairBaseUrl(req),
      });
    }
    if (!useHostedRemote && req.method === "GET" && url.pathname === "/api/remote/status") {
      const sessionId = url.searchParams.get("sessionId");
      const session = pairing.getSession(sessionId);
      return sendJson(res, session ? 200 : 404, session ? {
        status: session.closed ? "closed" : "active",
        expiresAt: session.expiresAt,
        devices: pairing.listDevices(sessionId),
        pcSocketId: session.pcSocketId || null,
      } : { error: "Pairing session not found or expired." });
    }
    if (!useHostedRemote && req.method === "POST" && url.pathname === "/api/remote/pair") {
      const sourceIp = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
      if (isRateLimited(pairingRequests, sourceIp, 10, 60_000)) {
        return sendJson(res, 429, { error: "Too many pairing requests. Try again later." });
      }
      const body = await readJson(req);
      const pair = pairing.validatePairing(String(body.sessionId || ""), String(body.token || ""));
      if (!pair) return sendJson(res, 400, { error: "Invalid, expired, or already-used pairing token." });
      pairing.setDeviceName(pair.session.id, pair.device.id, body.deviceName);
      return sendJson(res, 200, {
        sessionId: pair.session.id,
        deviceId: pair.device.id,
        deviceKey: pair.device.key,
        status: "awaiting_approval",
      });
    }
    if (!useHostedRemote && req.method === "POST" && url.pathname === "/api/remote/action") {
      const body = await readJson(req);
      const authorization = String(req.headers.authorization || "");
      const pcSecret = authorization.replace(/^Bearer /, "");
      const session = pairing.validatePc(String(body.sessionId || ""), pcSecret);
      if (!session) return sendJson(res, 401, { error: "Invalid or expired PC session credentials." });
      if (body.action === "new-pairing-token") {
        const pairingToken = pairing.createAdditionalPairingToken(session.id);
        return sendJson(res, 200, {
          pairingToken,
          pairBaseUrl: getLanPairBaseUrl(req),
        });
      }
      return sendJson(res, 400, { error: "Unsupported PC action." });
    }
    await handle(req, res);
  } catch (error) {
    if (!res.headersSent) sendJson(res, 400, { error: error instanceof Error ? error.message : "Bad request." });
  }
});

const io = new SocketServer(httpServer, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  pingInterval: 15_000,
  pingTimeout: 10_000,
});

function devicesRoom(sessionId) {
  return `session:${sessionId}`;
}

io.on("connection", (socket) => {
  const auth = socket.handshake.auth || {};

  if (auth.role === "pc") {
    const session = pairing.validatePc(String(auth.sessionId || ""), String(auth.pcSecret || ""));
    if (!session) {
      socket.emit("remote:error", { code: "unauthorized", message: "Invalid PC session credentials." });
      socket.disconnect(true);
      return;
    }
    socket.data.role = "pc";
    socket.data.sessionId = session.id;
    session.pcSocketId = socket.id;
    socket.join(devicesRoom(session.id));
    socket.emit("remote:session", {
      status: "waiting",
      expiresAt: session.expiresAt,
      devices: pairing.listDevices(session.id),
      state: session.state,
    });

    socket.on("remote:approve", ({ deviceId } = {}) => {
      if (typeof deviceId !== "string") return;
      const device = pairing.approveDevice(session.id, deviceId);
      if (!device) return;
      io.to(devicesRoom(session.id)).emit("remote:devices", pairing.listDevices(session.id));
      io.to(devicesRoom(session.id)).emit("remote:approved", { deviceId: device.id, pcSocketId: socket.id });
    });

    socket.on("remote:disconnect-device", ({ deviceId } = {}) => {
      if (typeof deviceId !== "string") return;
      const device = pairing.disconnectDevice(session.id, deviceId);
      if (!device) return;
      io.to(devicesRoom(session.id)).emit("remote:disconnected", { deviceId: device.id });
      io.to(devicesRoom(session.id)).emit("remote:devices", pairing.listDevices(session.id));
    });

    socket.on("remote:disconnect-all", () => {
      pairing.disconnectAll(session.id);
      io.to(devicesRoom(session.id)).emit("remote:disconnected", { all: true });
      io.to(devicesRoom(session.id)).emit("remote:devices", pairing.listDevices(session.id));
    });

    socket.on("remote:delete-device", ({ deviceId } = {}) => {
      if (typeof deviceId !== "string") return;
      const device = pairing.deleteDevice(session.id, deviceId);
      if (!device) return;
      io.to(devicesRoom(session.id)).emit("remote:devices", pairing.listDevices(session.id));
    });

    socket.on("remote:close", () => {
      pairing.closeSession(session.id);
      io.to(devicesRoom(session.id)).emit("remote:closed");
      io.in(devicesRoom(session.id)).socketsLeave(devicesRoom(session.id));
    });

    socket.on("remote:state-update", (update) => {
      const state = pairing.updateState(session.id, update);
      if (state) socket.to(devicesRoom(session.id)).emit("remote:state", state);
    });

    socket.on("disconnect", () => {
      // The session remains available for reconnection until it expires.
    });
    return;
  }

  if (auth.role === "phone") {
    const phone = pairing.validatePhone(String(auth.sessionId || ""), String(auth.deviceKey || ""));
    if (!phone) {
      socket.emit("remote:error", { code: "unauthorized", message: "Device is not approved or has been revoked." });
      socket.disconnect(true);
      return;
    }
    phone.device.socketId = socket.id;
    socket.data.role = "phone";
    socket.data.sessionId = phone.session.id;
    socket.data.deviceId = phone.device.id;
    socket.join(devicesRoom(phone.session.id));
    socket.emit("remote:connected", {
      device: { id: phone.device.id, name: phone.device.name, status: phone.device.status },
      state: phone.session.state,
    });
    io.to(devicesRoom(phone.session.id)).emit("remote:devices", pairing.listDevices(phone.session.id));

    socket.on("remote:command", (command) => {
      if (isRateLimited(commandWindows, socket.id, 30, 1_000)) {
        socket.emit("remote:error", { code: "rate_limited", message: "Too many remote commands." });
        return;
      }
      if (!validRemoteCommand(command)) return;
      const state = pairing.updateState(phone.session.id, { [command.type]: command.payload ?? null });
      io.to(devicesRoom(phone.session.id)).emit("remote:command", {
        ...command,
        deviceId: phone.device.id,
        sequence: Date.now(),
      });
      if (state) io.to(devicesRoom(phone.session.id)).emit("remote:state", state);
    });

    socket.on("webrtc:offer", ({ targetSocketId, description } = {}) => {
      if (typeof targetSocketId !== "string" || !description) return;
      io.to(targetSocketId).emit("webrtc:offer", { fromSocketId: socket.id, description });
    });
    socket.on("webrtc:answer", ({ targetSocketId, description } = {}) => {
      if (typeof targetSocketId !== "string" || !description) return;
      io.to(targetSocketId).emit("webrtc:answer", { fromSocketId: socket.id, description });
    });
    socket.on("webrtc:ice", ({ targetSocketId, candidate } = {}) => {
      if (typeof targetSocketId !== "string" || !candidate) return;
      io.to(targetSocketId).emit("webrtc:ice", { fromSocketId: socket.id, candidate });
    });
    socket.on("remote:disconnect-self", () => {
      pairing.disconnectDevice(phone.session.id, phone.device.id);
      io.to(devicesRoom(phone.session.id)).emit("remote:disconnected", { deviceId: phone.device.id });
      io.to(devicesRoom(phone.session.id)).emit("remote:devices", pairing.listDevices(phone.session.id));
    });

    socket.on("disconnect", () => {
      const current = pairing.getSession(phone.session.id);
      if (!current) return;
      const device = current.devices.get(phone.device.id);
      if (device) device.socketId = null;
      io.to(devicesRoom(current.id)).emit("remote:devices", pairing.listDevices(current.id));
    });
    return;
  }

  socket.emit("remote:error", { code: "unauthorized", message: "Missing or invalid connection role." });
  socket.disconnect(true);
});

setInterval(() => {
  for (const [sessionId, session] of pairing.sessions) {
    if (session.closed || session.expiresAt <= Date.now()) pairing.sessions.delete(sessionId);
  }
  const now = Date.now();
  for (const [key, entry] of pairingRequests) if (entry.resetAt <= now) pairingRequests.delete(key);
  for (const [key, entry] of commandWindows) if (entry.resetAt <= now) commandWindows.delete(key);
}, 60_000).unref();

httpServer.listen(port, hostname, () => {
  console.log(`Sermon Bridge listening at http://${hostname}:${port}`);
});
