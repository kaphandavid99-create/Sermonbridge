import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

export class RemotePairingService {
  constructor({ sessionTtlMs = 10 * 60 * 1000 } = {}) {
    this.sessionTtlMs = sessionTtlMs;
    this.sessions = new Map();
  }

  createSession() {
    const now = Date.now();
    const sessionId = randomUUID();
    const pairingToken = randomBytes(32).toString("base64url");
    const pcSecret = randomBytes(32).toString("base64url");
    const session = {
      id: sessionId,
      pairingToken,
      pcSecret,
      createdAt: now,
      expiresAt: now + this.sessionTtlMs,
      closed: false,
      devices: new Map(),
      state: {},
    };
    this.sessions.set(sessionId, session);
    return {
      sessionId,
      pairingToken,
      pcSecret,
      expiresAt: session.expiresAt,
    };
  }

  getSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    if (session.closed || session.expiresAt <= Date.now()) {
      this.sessions.delete(sessionId);
      return null;
    }
    return session;
  }

  validatePairing(sessionId, pairingToken) {
    const session = this.getSession(sessionId);
    if (!session || !pairingToken) return null;
    const expected = Buffer.from(session.pairingToken);
    const supplied = Buffer.from(String(pairingToken));
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
    session.pairingToken = "";
    const deviceId = randomUUID();
    const deviceKey = randomBytes(32).toString("base64url");
    const device = {
      id: deviceId,
      key: deviceKey,
      name: "Mobile device",
      status: "awaiting_approval",
      connectedAt: null,
      socketId: null,
    };
    session.devices.set(deviceId, device);
    return { session, device };
  }

  createAdditionalPairingToken(sessionId) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    session.pairingToken = randomBytes(32).toString("base64url");
    return session.pairingToken;
  }

  validatePc(sessionId, pcSecret) {
    const session = this.getSession(sessionId);
    if (!session || !pcSecret) return null;
    const expected = Buffer.from(session.pcSecret);
    const supplied = Buffer.from(String(pcSecret));
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
    return session;
  }

  validatePhone(sessionId, deviceKey) {
    const session = this.getSession(sessionId);
    if (!session || !deviceKey) return null;
    for (const device of session.devices.values()) {
      const expected = Buffer.from(device.key);
      const supplied = Buffer.from(String(deviceKey));
      if (expected.length === supplied.length && timingSafeEqual(expected, supplied)) {
        if (device.status !== "connected") return null;
        return { session, device };
      }
    }
    return null;
  }

  approveDevice(sessionId, deviceId) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    const device = session.devices.get(deviceId);
    if (!device) return null;
    device.status = "connected";
    device.connectedAt = Date.now();
    return device;
  }

  setDeviceName(sessionId, deviceId, name) {
    const session = this.getSession(sessionId);
    const device = session?.devices.get(deviceId);
    if (!device) return null;
    device.name = String(name).trim().slice(0, 60) || "Mobile device";
    return device;
  }

  disconnectDevice(sessionId, deviceId) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    const device = session.devices.get(deviceId);
    if (!device) return null;
    device.status = "disconnected";
    device.socketId = null;
    return device;
  }

  disconnectAll(sessionId) {
    const session = this.getSession(sessionId);
    if (!session) return false;
    for (const device of session.devices.values()) {
      device.status = "disconnected";
      device.socketId = null;
    }
    return true;
  }

  deleteDevice(sessionId, deviceId) {
    const session = this.getSession(sessionId);
    if (!session) return null;
    const device = session.devices.get(deviceId);
    if (!device) return null;
    session.devices.delete(deviceId);
    return device;
  }

  closeSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    session.closed = true;
    for (const device of session.devices.values()) {
      device.status = "disconnected";
      device.socketId = null;
    }
    return true;
  }

  listDevices(sessionId) {
    const session = this.getSession(sessionId);
    if (!session) return [];
    return [...session.devices.values()].map(({ key, ...device }) => device);
  }

  updateState(sessionId, update) {
    const session = this.getSession(sessionId);
    if (!session || !update || typeof update !== "object") return null;
    session.state = { ...session.state, ...update };
    return session.state;
  }
}
