import test from "node:test";
import assert from "node:assert/strict";
import { RemotePairingService } from "../lib/remote-pairing.mjs";

test("pairing tokens are random, single-use, and expire", async () => {
  const service = new RemotePairingService({ sessionTtlMs: 50 });
  const created = service.createSession();
  assert.equal(created.pairingToken.length >= 32, true);

  const first = service.validatePairing(created.sessionId, created.pairingToken);
  assert.ok(first);
  assert.equal(service.validatePairing(created.sessionId, created.pairingToken), null);

  const expired = new RemotePairingService({ sessionTtlMs: 1 });
  const short = expired.createSession();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(expired.validatePairing(short.sessionId, short.pairingToken), null);
});

test("approval and device revocation are enforced", () => {
  const service = new RemotePairingService();
  const created = service.createSession();
  const paired = service.validatePairing(created.sessionId, created.pairingToken);
  assert.ok(paired);
  assert.equal(service.validatePhone(created.sessionId, paired.device.key), null);

  const approved = service.approveDevice(created.sessionId, paired.device.id);
  assert.ok(approved);
  assert.ok(service.validatePhone(created.sessionId, paired.device.key));

  assert.ok(service.disconnectDevice(created.sessionId, paired.device.id));
  assert.equal(service.validatePhone(created.sessionId, paired.device.key), null);
});

test("deleted devices no longer occupy the pairing list", () => {
  const service = new RemotePairingService();
  const created = service.createSession();
  const paired = service.validatePairing(created.sessionId, created.pairingToken);
  assert.ok(paired);
  assert.equal(service.listDevices(created.sessionId).length, 1);

  assert.ok(service.deleteDevice(created.sessionId, paired.device.id));
  assert.deepEqual(service.listDevices(created.sessionId), []);
});

test("a fresh pairing token can be issued for an existing session", () => {
  const service = new RemotePairingService();
  const created = service.createSession();
  const firstToken = created.pairingToken;
  const nextToken = service.createAdditionalPairingToken(created.sessionId);
  assert.ok(nextToken);
  assert.notEqual(nextToken, firstToken);
  assert.ok(service.validatePairing(created.sessionId, nextToken));
});

test("PC credentials and command state are isolated by session", () => {
  const service = new RemotePairingService();
  const first = service.createSession();
  const second = service.createSession();

  assert.ok(service.validatePc(first.sessionId, first.pcSecret));
  assert.equal(service.validatePc(first.sessionId, second.pcSecret), null);
  assert.ok(service.updateState(first.sessionId, { scripture: { reference: "John 3" } }));
  assert.deepEqual(service.getSession(first.sessionId).state, { scripture: { reference: "John 3" } });
  assert.deepEqual(service.getSession(second.sessionId).state, {});
});
