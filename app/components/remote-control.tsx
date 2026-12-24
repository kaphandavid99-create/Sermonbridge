"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { createClient, type PubSubClient } from "@ably/pubsub-device";
import { io, type Socket } from "socket.io-client";
import QRCode from "qrcode";
import { isRemoteCommand, remoteEventsChannel, remoteSignalChannel } from "@/lib/remote-protocol";
import {
  Check,
  Mic,
  MicOff,
  PhoneOff,
  Play,
  QrCode,
  Smartphone,
  Unplug,
  Users,
  X,
  Trash2,
} from "lucide-react";

type RemoteDevice = {
  id: string;
  name: string;
  status: string;
  connectedAt: number | null;
};

type RemoteCommand = {
  type: string;
  payload?: unknown;
};

const PROJECTOR_CHANNEL = "sermonbridge-projector";
const PC_CREDENTIALS_KEY = "sermonbridge-remote-pc";
const DEVICE_KEY = "sermonbridge-remote-device";
const USE_HOSTED_RELAY = process.env.NEXT_PUBLIC_REMOTE_PROVIDER === "ably";

function isDesktop() {
  return window.matchMedia("(min-width: 1024px)").matches;
}

function subscribeDesktop(callback: () => void) {
  const mediaQuery = window.matchMedia("(min-width: 1024px)");
  mediaQuery.addEventListener("change", callback);
  return () => mediaQuery.removeEventListener("change", callback);
}

function getDesktopSnapshot() {
  return isDesktop();
}

function getDesktopServerSnapshot() {
  return false;
}

function shortName() {
  const userAgent = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "iPhone";
  if (/Android/i.test(userAgent)) return "Android phone";
  return "Mobile device";
}

function getPairingLink(baseUrl: unknown, data: { sessionId: string; pairingToken: string }) {
  const fallback = typeof baseUrl === "string" && /^https?:\/\//.test(baseUrl)
    ? baseUrl
    : window.location.origin;
  const url = new URL("/pair", fallback);
  url.searchParams.set("remoteSession", data.sessionId);
  url.searchParams.set("remoteToken", data.pairingToken);
  return url.toString();
}

async function remoteApiRequest(path: string, credential: string, body: Record<string, unknown>) {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${credential}`,
    },
    body: JSON.stringify(body),
  });
  const result: unknown = await response.json();
  if (!response.ok) {
    void result;
    throw new Error("We couldn't complete this action. Please try again.");
  }
  return result;
}

async function getIceServers(
  sessionId: string,
  role: "pc" | "phone",
  credential: string,
  deviceId?: string,
) {
  if (!USE_HOSTED_RELAY) {
    return [
      { urls: process.env.NEXT_PUBLIC_STUN_URL || "stun:stun.l.google.com:19302" },
      ...(process.env.NEXT_PUBLIC_TURN_URL
        ? [{ urls: process.env.NEXT_PUBLIC_TURN_URL, username: process.env.NEXT_PUBLIC_TURN_USERNAME, credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL }]
        : []),
    ];
  }
  const params = new URLSearchParams({ sessionId, role });
  if (deviceId) params.set("deviceId", deviceId);
  const response = await fetch(`/api/remote/ice?${params}`, {
    headers: { Authorization: `Bearer ${credential}` },
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok || !Array.isArray(data.iceServers)) {
    throw new Error("We couldn't prepare the remote connection.");
  }
  return data.iceServers as RTCIceServer[];
}

export function RemoteControl() {
  const desktop = useSyncExternalStore(subscribeDesktop, getDesktopSnapshot, getDesktopServerSnapshot);
  const [modalOpen, setModalOpen] = useState(false);
  const [status, setStatus] = useState("Waiting for connection");
  const [devices, setDevices] = useState<RemoteDevice[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [pairLink, setPairLink] = useState("");
  const [error, setError] = useState("");
  const [scanOpen, setScanOpen] = useState(false);
  const [mobileStatus, setMobileStatus] = useState("Disconnected");
  const [manualPairLink, setManualPairLink] = useState("");
  const [micActive, setMicActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const scanRef = useRef<{ stop: () => Promise<void>; clear: () => void | Promise<void> } | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const pcPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pcAudioRef = useRef<HTMLAudioElement | null>(null);
  const pcSocketIdRef = useRef<string | null>(null);
  const pcCredentialsRef = useRef<{ sessionId: string; pcSecret: string } | null>(null);
  const phoneCredentialsRef = useRef<{ sessionId: string; deviceId: string; deviceKey: string } | null>(null);
  const hostedRelayRef = useRef<PubSubClient | null>(null);
  const hostedChannelsRef = useRef<Set<string>>(new Set());
  const pairingAttemptRef = useRef<Set<string>>(new Set());
  const linkPairStartedRef = useRef(false);
  const suppressBroadcastRef = useRef<string[]>([]);

  const applyProjectorCommand = useCallback((command: RemoteCommand) => {
    const channel = channelRef.current ?? new BroadcastChannel(PROJECTOR_CHANNEL);
    channelRef.current = channel;
    suppressBroadcastRef.current.push(JSON.stringify({ type: command.type, payload: command.payload }));
    channel.postMessage(command);
  }, []);

  const postLocalCommand = useCallback((command: RemoteCommand) => {
    if (USE_HOSTED_RELAY) {
      const pc = pcCredentialsRef.current;
      const phone = phoneCredentialsRef.current;
      const credentials = pc
        ? { sessionId: pc.sessionId, command }
        : phone
          ? { sessionId: phone.sessionId, deviceId: phone.deviceId, command }
          : null;
      const secret = pc?.pcSecret ?? phone?.deviceKey;
      if (credentials && secret) {
        void remoteApiRequest("/api/remote/command", secret, credentials)
          .catch(() => setError("We couldn't send the remote control action. Please try again."));
      }
      return;
    }
    socketRef.current?.emit("remote:command", command);
  }, []);

  useEffect(() => {
    channelRef.current = new BroadcastChannel(PROJECTOR_CHANNEL);
    const pcPeers = pcPeersRef.current;
    channelRef.current.onmessage = (event) => {
      if (!isRemoteCommand(event.data)) return;
      const serialized = JSON.stringify({ type: event.data.type, payload: event.data.payload });
      const suppressed = suppressBroadcastRef.current[0];
      if (suppressed === serialized) {
        suppressBroadcastRef.current.shift();
        return;
      }
      const hasHostedCredentials = Boolean(pcCredentialsRef.current || phoneCredentialsRef.current);
      if (USE_HOSTED_RELAY ? hasHostedCredentials : socketRef.current?.connected) {
        postLocalCommand({ type: event.data.type, payload: event.data.payload });
      }
    };

    return () => {
      channelRef.current?.close();
      socketRef.current?.disconnect();
      hostedRelayRef.current?.close();
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      peerRef.current?.close();
      pcPeers.forEach((peer) => peer.close());
    };
  }, [postLocalCommand]);

  const createHostedRelay = useCallback((
    sessionId: string,
    role: "pc" | "phone",
    credential: string,
    deviceId?: string,
  ) => createClient({
    authUrl: "/api/remote/auth",
    authMethod: "GET",
    authParams: {
      sessionId,
      role,
      credential,
      ...(deviceId ? { deviceId } : {}),
    },
    authHeaders: { Authorization: `Bearer ${credential}` },
  }), []);

  const sendHostedSignal = useCallback(async (
    sessionId: string,
    role: "pc" | "phone",
    credential: string,
    deviceId: string,
    type: "offer" | "answer" | "ice",
    value: unknown,
  ) => {
    await remoteApiRequest("/api/remote/signal", credential, { sessionId, role, deviceId, type, value });
  }, []);

  const stopPhoneMicrophone = useCallback(() => {
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    setMicActive(false);
    setMicMuted(false);
  }, []);

  const connectPcSocket = useCallback(async (sessionId: string, pcSecret: string) => {
    socketRef.current?.disconnect();
    if (USE_HOSTED_RELAY) {
      hostedRelayRef.current?.close();
      hostedChannelsRef.current.clear();
      pcCredentialsRef.current = { sessionId, pcSecret };
      const relay = createHostedRelay(sessionId, "pc", pcSecret);
      hostedRelayRef.current = relay;
      relay.connection.on("failed", () => setStatus("Connection interrupted"));

      const subscribeDeviceSignal = async (deviceId: string) => {
        const channelName = remoteSignalChannel(sessionId, deviceId);
        if (hostedChannelsRef.current.has(channelName)) return;
        const signalChannel = relay.channels.get(channelName);
        await signalChannel.subscribe(async (signalMessage) => {
          if (signalMessage.name !== "webrtc:signal" || signalMessage.data?.role !== "phone") return;
          const signal = signalMessage.data as {
            deviceId: string;
            type: "offer" | "answer" | "ice";
            value: RTCSessionDescriptionInit | RTCIceCandidateInit;
          };
          if (signal.deviceId !== deviceId) return;
          if (signal.type === "offer" && "type" in signal.value) {
            const iceServers = await getIceServers(sessionId, "pc", pcSecret, deviceId);
            const peer = new RTCPeerConnection({
              iceServers,
            });
            pcPeersRef.current.set(deviceId, peer);
            peer.ontrack = (event) => {
              if (!pcAudioRef.current) {
                pcAudioRef.current = new Audio();
                pcAudioRef.current.autoplay = true;
                document.body.appendChild(pcAudioRef.current);
              }
              pcAudioRef.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
              void pcAudioRef.current.play().catch(() => undefined);
            };
            peer.onicecandidate = (event) => {
              if (event.candidate) {
                void sendHostedSignal(sessionId, "pc", pcSecret, deviceId, "ice", event.candidate.toJSON());
              }
            };
            await peer.setRemoteDescription(signal.value);
            const answer = await peer.createAnswer();
            await peer.setLocalDescription(answer);
            await sendHostedSignal(sessionId, "pc", pcSecret, deviceId, "answer", peer.localDescription);
            return;
          }
          if (signal.type === "ice") {
            await pcPeersRef.current.get(deviceId)?.addIceCandidate(signal.value as RTCIceCandidateInit);
          }
        });
        hostedChannelsRef.current.add(channelName);
      };
      const syncPcDevices = async (nextDevices: RemoteDevice[]) => {
        setDevices(nextDevices);
        setStatus(nextDevices.some((device) => device.status === "connected") ? "Connected" : "Waiting for connection");
        const connectedIds = nextDevices
          .filter((device) => device.status === "connected")
          .map((device) => device.id);
        if (connectedIds.length) {
          await relay.auth.authorize();
          await Promise.all(connectedIds.map(subscribeDeviceSignal));
        }
      };

      const eventChannel = relay.channels.get(remoteEventsChannel(sessionId));
      await eventChannel.subscribe(async (message) => {
        if (message.name === "remote:devices" && Array.isArray(message.data)) {
          try {
            await syncPcDevices(message.data as RemoteDevice[]);
          } catch (caught) {
            setError("We couldn't connect your microphone.");
          }
          return;
        }
        if (message.name === "remote:command") applyProjectorCommand(message.data as RemoteCommand);
        if (message.name === "remote:approved" && message.data?.deviceId) {
          setDevices((current) => current.map((device) => device.id === message.data.deviceId
            ? { ...device, status: "connected" }
            : device));
        }
        if (message.name === "remote:disconnected") {
          const deviceId = message.data?.deviceId;
          setDevices((current) => current.map((device) => (
            message.data?.all || device.id === deviceId ? { ...device, status: "disconnected" } : device
          )));
          if (message.data?.all || typeof deviceId === "string") {
            if (deviceId) {
              pcPeersRef.current.get(deviceId)?.close();
              pcPeersRef.current.delete(deviceId);
            } else {
              pcPeersRef.current.forEach((peer) => peer.close());
              pcPeersRef.current.clear();
            }
          }
          const channelsToRemove = [...hostedChannelsRef.current].filter((channelName) =>
            channelName.includes(":signal:") && (!deviceId || channelName === remoteSignalChannel(sessionId, deviceId)),
          );
          try {
            await Promise.all(channelsToRemove.map(async (channelName) => {
              await relay.channels.get(channelName).unsubscribe();
              hostedChannelsRef.current.delete(channelName);
            }));
          } catch (caught) {
            setError("We couldn't disconnect the remote microphone.");
          }
        }
        if (message.name === "remote:closed") {
          setStatus("Disconnected");
          setDevices([]);
          setModalOpen(false);
          setError("The pairing session was closed.");
          localStorage.removeItem(PC_CREDENTIALS_KEY);
          pcCredentialsRef.current = null;
          pcPeersRef.current.forEach((peer) => peer.close());
          pcPeersRef.current.clear();
          relay.close();
        }
      });
      hostedChannelsRef.current.add(remoteEventsChannel(sessionId));

      const response = await fetch(`/api/remote/status?sessionId=${encodeURIComponent(sessionId)}&role=pc`, {
        headers: { Authorization: `Bearer ${pcSecret}` },
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error("We couldn't restore the remote connection.");
      await syncPcDevices(data.devices ?? []);
      if (data.state && typeof data.state === "object") {
        for (const [type, payload] of Object.entries(data.state)) applyProjectorCommand({ type, payload });
      }
      return;
    }
    const socket = io({ auth: { role: "pc", sessionId, pcSecret }, reconnection: true, reconnectionDelayMax: 5_000 });
    socketRef.current = socket;
    socket.on("connect", () => setStatus("Waiting for connection"));
    socket.on("remote:session", (session) => {
      setStatus(session.devices?.some((device: RemoteDevice) => device.status === "connected") ? "Connected" : "Waiting for connection");
      setDevices(session.devices ?? []);
      if (session.state && typeof session.state === "object") {
        for (const [type, payload] of Object.entries(session.state)) applyProjectorCommand({ type, payload });
      }
    });
    socket.on("remote:devices", (nextDevices: RemoteDevice[]) => {
      setDevices(nextDevices);
      setStatus(nextDevices.some((device) => device.status === "connected") ? "Connected" : "Waiting for connection");
    });
    socket.on("remote:approved", ({ deviceId }: { deviceId: string }) => {
      setStatus("Connected");
      setDevices((current) => current.map((device) => device.id === deviceId ? { ...device, status: "connected" } : device));
    });
    socket.on("remote:command", (command) => applyProjectorCommand(command));
    socket.on("remote:state", (state) => {
      if (!state || typeof state !== "object") return;
      for (const [type, payload] of Object.entries(state)) applyProjectorCommand({ type, payload });
    });
    socket.on("remote:closed", () => {
      setStatus("Disconnected");
      setDevices([]);
      setModalOpen(false);
      setError("The pairing session was closed.");
      localStorage.removeItem(PC_CREDENTIALS_KEY);
    });
    socket.on("remote:error", (payload: { message?: string }) => setError(payload.message || "Connection error"));
    socket.on("connect_error", () => setStatus("Connection interrupted"));
    socket.on("disconnect", () => setStatus("Disconnected"));

    socket.on("webrtc:offer", async ({ fromSocketId, description }: { fromSocketId: string; description: RTCSessionDescriptionInit }) => {
      const peer = new RTCPeerConnection({
        iceServers: [
          { urls: process.env.NEXT_PUBLIC_STUN_URL || "stun:stun.l.google.com:19302" },
          ...(process.env.NEXT_PUBLIC_TURN_URL
            ? [{ urls: process.env.NEXT_PUBLIC_TURN_URL, username: process.env.NEXT_PUBLIC_TURN_USERNAME, credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL }]
            : []),
        ],
      });
      pcPeersRef.current.set(fromSocketId, peer);
      peer.ontrack = (event) => {
        if (!pcAudioRef.current) {
          pcAudioRef.current = new Audio();
          pcAudioRef.current.autoplay = true;
          pcAudioRef.current.controls = false;
          document.body.appendChild(pcAudioRef.current);
        }
        pcAudioRef.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void pcAudioRef.current.play().catch(() => undefined);
      };
      peer.onicecandidate = (event) => {
        if (event.candidate) socket.emit("webrtc:ice", { targetSocketId: fromSocketId, candidate: event.candidate });
      };
      await peer.setRemoteDescription(description);
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      socket.emit("webrtc:answer", { targetSocketId: fromSocketId, description: peer.localDescription });
    });
    socket.on("webrtc:ice", async ({ fromSocketId, candidate }: { fromSocketId: string; candidate: RTCIceCandidateInit }) => {
      await pcPeersRef.current.get(fromSocketId)?.addIceCandidate(candidate);
    });
  }, [applyProjectorCommand, createHostedRelay, sendHostedSignal]);

  const openPcPairing = useCallback(async () => {
    setModalOpen(true);
    setError("");
    try {
      const raw = localStorage.getItem(PC_CREDENTIALS_KEY);
      if (raw) {
        let credentials: { sessionId?: string; pcSecret?: string };
        try {
          credentials = JSON.parse(raw) as { sessionId?: string; pcSecret?: string };
        } catch {
          credentials = {};
        }
        if (credentials.sessionId && credentials.pcSecret) {
          try {
            pcCredentialsRef.current = {
              sessionId: credentials.sessionId,
              pcSecret: credentials.pcSecret,
            };
            const result = await remoteApiRequest("/api/remote/action", credentials.pcSecret, {
              sessionId: credentials.sessionId,
              action: "new-pairing-token",
            }) as { pairingToken: string; pairBaseUrl?: string };
            const link = getPairingLink(result.pairBaseUrl, {
              sessionId: credentials.sessionId,
              pairingToken: result.pairingToken,
            });
            setPairLink(link);
            setQrDataUrl(await QRCode.toDataURL(link, { width: 320, margin: 2 }));
            await connectPcSocket(credentials.sessionId, credentials.pcSecret);
            return;
          } catch {
            localStorage.removeItem(PC_CREDENTIALS_KEY);
            pcCredentialsRef.current = null;
          }
        }
      }
      const response = await fetch("/api/remote/session", { method: "POST" });
      const data = await response.json() as {
        sessionId: string;
        pcSecret: string;
        pairingToken: string;
        pairBaseUrl?: string;
      };
      if (!response.ok) throw new Error("We couldn't prepare the connection.");
      localStorage.setItem(PC_CREDENTIALS_KEY, JSON.stringify({ sessionId: data.sessionId, pcSecret: data.pcSecret }));
      pcCredentialsRef.current = { sessionId: data.sessionId, pcSecret: data.pcSecret };
      const link = getPairingLink(data.pairBaseUrl, {
        sessionId: data.sessionId,
        pairingToken: data.pairingToken,
      });
      setPairLink(link);
      setQrDataUrl(await QRCode.toDataURL(link, { width: 320, margin: 2 }));
      setStatus("Waiting for connection");
      await connectPcSocket(data.sessionId, data.pcSecret);
    } catch (caught) {
      setError("We couldn't prepare the connection. Please try again.");
    }
  }, [connectPcSocket]);

  const reconnectPcSession = useCallback(async () => {
    try {
      const raw = localStorage.getItem(PC_CREDENTIALS_KEY);
      if (!raw) return;
      const credentials = JSON.parse(raw) as { sessionId?: string; pcSecret?: string };
      if (!credentials.sessionId || !credentials.pcSecret) return;
      pcCredentialsRef.current = { sessionId: credentials.sessionId, pcSecret: credentials.pcSecret };
      await connectPcSocket(credentials.sessionId, credentials.pcSecret);
      if (USE_HOSTED_RELAY) {
        const result = await remoteApiRequest("/api/remote/action", credentials.pcSecret, {
          sessionId: credentials.sessionId,
          action: "new-pairing-token",
        }) as { pairingToken: string; pairBaseUrl?: string };
        const link = getPairingLink(result.pairBaseUrl, {
          sessionId: credentials.sessionId,
          pairingToken: result.pairingToken,
        });
        setPairLink(link);
        setQrDataUrl(await QRCode.toDataURL(link, { width: 320, margin: 2 }));
      }
    } catch (caught) {
      setStatus("Connection interrupted");
      setError("We couldn't reconnect this device.");
    }
  }, [connectPcSocket]);

  useEffect(() => {
    if (!USE_HOSTED_RELAY || !desktop) return;
    const timer = window.setTimeout(() => void reconnectPcSession(), 0);
    return () => window.clearTimeout(timer);
  }, [desktop, reconnectPcSession]);

  const closePcModal = useCallback(() => {
    setModalOpen(false);
  }, []);

  const performPcAction = useCallback(async (action: string, deviceId?: string) => {
    if (USE_HOSTED_RELAY) {
      const credentials = pcCredentialsRef.current;
      if (!credentials) throw new Error("Please connect this device before continuing.");
      const result = await remoteApiRequest("/api/remote/action", credentials.pcSecret, {
        sessionId: credentials.sessionId,
        action,
        ...(deviceId ? { deviceId } : {}),
      }) as {
        devices?: RemoteDevice[];
        pairingToken?: string;
        expiresAt?: number;
        pairBaseUrl?: string;
      };
      if (result.devices) setDevices(result.devices);
      if (result.pairingToken) {
        const link = getPairingLink(result.pairBaseUrl, {
          sessionId: credentials.sessionId,
          pairingToken: result.pairingToken,
        });
        setPairLink(link);
        setQrDataUrl(await QRCode.toDataURL(link, { width: 320, margin: 2 }));
      }
      return;
    }
    if (action === "approve") socketRef.current?.emit("remote:approve", { deviceId });
    if (action === "disconnect-device") socketRef.current?.emit("remote:disconnect-device", { deviceId });
    if (action === "disconnect-all") socketRef.current?.emit("remote:disconnect-all");
  }, []);

  const disconnectDevice = useCallback((deviceId: string) => {
    if (USE_HOSTED_RELAY) {
      void performPcAction("disconnect-device", deviceId).catch((caught: unknown) => {
        setError("We couldn't disconnect the device.");
      });
      return;
    }
    socketRef.current?.emit("remote:disconnect-device", { deviceId });
  }, [performPcAction]);

  const deleteDevice = useCallback((deviceId: string) => {
    if (USE_HOSTED_RELAY) {
      void performPcAction("delete-device", deviceId).catch((caught: unknown) => {
        setError("We couldn't remove the device.");
      });
      return;
    }
    socketRef.current?.emit("remote:delete-device", { deviceId });
  }, [performPcAction]);

  const disconnectAll = useCallback(() => {
    if (USE_HOSTED_RELAY) {
      void performPcAction("disconnect-all").catch((caught: unknown) => {
        setError("We couldn't disconnect the devices.");
      });
      return;
    }
    socketRef.current?.emit("remote:disconnect-all");
  }, [performPcAction]);
  const approveDevice = useCallback((deviceId: string) => {
    if (USE_HOSTED_RELAY) {
      void performPcAction("approve", deviceId).catch((caught: unknown) => {
        setError("We couldn't approve the device.");
      });
      return;
    }
    socketRef.current?.emit("remote:approve", { deviceId });
  }, [performPcAction]);

  const refreshPairingCode = useCallback(() => {
    void performPcAction("new-pairing-token").catch((caught: unknown) => {
      setError("We couldn't refresh the connection code.");
    });
  }, [performPcAction]);

  const connectHostedPhone = useCallback(async (
    sessionId: string,
    deviceId: string,
    deviceKey: string,
  ) => {
    hostedRelayRef.current?.close();
    hostedChannelsRef.current.clear();
    phoneCredentialsRef.current = { sessionId, deviceId, deviceKey };
    const relay = createHostedRelay(sessionId, "phone", deviceKey, deviceId);
    hostedRelayRef.current = relay;
    relay.connection.on("connected", () => setMobileStatus("Connected"));
    relay.connection.on("failed", () => setMobileStatus("Connection error"));

    const eventChannel = relay.channels.get(remoteEventsChannel(sessionId));
    await eventChannel.subscribe((message) => {
      if (message.name === "remote:command") applyProjectorCommand(message.data as RemoteCommand);
      if (message.name === "remote:state" && message.data && typeof message.data === "object") {
        for (const [type, payload] of Object.entries(message.data)) applyProjectorCommand({ type, payload });
      }
      if (message.name === "remote:disconnected" && (message.data?.all || message.data?.deviceId === deviceId)) {
        setMobileStatus("Disconnected");
        stopPhoneMicrophone();
        localStorage.removeItem(DEVICE_KEY);
        phoneCredentialsRef.current = null;
        relay.close();
        hostedRelayRef.current = null;
        hostedChannelsRef.current.clear();
      }
      if (message.name === "remote:closed") {
        setMobileStatus("Disconnected");
        stopPhoneMicrophone();
        setError("The connection was closed.");
        localStorage.removeItem(DEVICE_KEY);
        phoneCredentialsRef.current = null;
        relay.close();
        hostedRelayRef.current = null;
        hostedChannelsRef.current.clear();
      }
    });
    hostedChannelsRef.current.add(remoteEventsChannel(sessionId));

    const signalChannel = relay.channels.get(remoteSignalChannel(sessionId, deviceId));
    await signalChannel.subscribe(async (message) => {
      if (message.name !== "webrtc:signal" || message.data?.role !== "pc" || message.data?.deviceId !== deviceId) return;
      const signal = message.data as {
        type: "answer" | "ice";
        value: RTCSessionDescriptionInit | RTCIceCandidateInit;
      };
      if (signal.type === "answer" && "type" in signal.value) {
        await peerRef.current?.setRemoteDescription(signal.value);
      }
      if (signal.type === "ice") {
        await peerRef.current?.addIceCandidate(signal.value as RTCIceCandidateInit);
      }
    });
    hostedChannelsRef.current.add(remoteSignalChannel(sessionId, deviceId));
    setMobileStatus("Connected");
  }, [applyProjectorCommand, createHostedRelay, stopPhoneMicrophone]);

  const connectPhoneFromLink = useCallback(async (sessionId: string, token: string) => {
    const attemptKey = `${sessionId}:${token}`;
    if (pairingAttemptRef.current.has(attemptKey)) return;
    pairingAttemptRef.current.add(attemptKey);
    let paired = false;
    setMobileStatus("Awaiting approval");
    setError("");
    try {
      const deviceName = shortName();
      const response = await fetch("/api/remote/pair", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, token, deviceName }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error("We couldn't connect the device.");
      paired = true;
      localStorage.setItem(DEVICE_KEY, JSON.stringify({ sessionId: data.sessionId, deviceId: data.deviceId, deviceKey: data.deviceKey }));
      phoneCredentialsRef.current = { sessionId: data.sessionId, deviceId: data.deviceId, deviceKey: data.deviceKey };
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("remoteSession");
      cleanUrl.searchParams.delete("remoteToken");
      window.history.replaceState({}, "", cleanUrl);
      const deadline = Date.now() + 10 * 60 * 1000;
      let approvalAttempts = 0;
      const scheduleApprovalCheck = () => {
        const delay = Math.min(8_000, 1_000 * 2 ** Math.min(approvalAttempts, 3));
        approvalAttempts += 1;
        return window.setTimeout(() => {
          void waitForApproval().catch((caught: unknown) => {
            setMobileStatus("Connection error");
            setError("We couldn't check the connection status.");
          });
        }, delay);
      };
      const waitForApproval = async () => {
        if (Date.now() > deadline) {
          setMobileStatus("Session expired");
          setError("This connection code has expired. Please create a new one.");
          return;
        }
        const statusUrl = USE_HOSTED_RELAY
          ? `/api/remote/status?sessionId=${encodeURIComponent(data.sessionId)}&role=phone&deviceId=${encodeURIComponent(data.deviceId)}`
          : `/api/remote/status?sessionId=${encodeURIComponent(data.sessionId)}`;
        const statusResponse = await fetch(statusUrl, USE_HOSTED_RELAY
          ? { headers: { Authorization: `Bearer ${data.deviceKey}` }, cache: "no-store" }
          : {});
        const statusData = await statusResponse.json();
        const device = statusData.devices?.find((item: RemoteDevice) => item.id === data.deviceId);
        pcSocketIdRef.current = typeof statusData.pcSocketId === "string" ? statusData.pcSocketId : null;
        if (!statusResponse.ok) {
          setMobileStatus("Session expired");
          setError(statusData.error || "This connection code has expired. Please create a new one.");
          return;
        }
        if (USE_HOSTED_RELAY && device?.status === "connected") {
          await connectHostedPhone(data.sessionId, data.deviceId, data.deviceKey);
          return;
        }
        if (device?.status !== "connected") {
          scheduleApprovalCheck();
          return;
        }
        const socket = io({ auth: { role: "phone", sessionId: data.sessionId, deviceKey: data.deviceKey }, reconnection: true });
        socketRef.current = socket;
        socket.on("connect", () => setMobileStatus("Connected"));
        socket.on("remote:connected", () => setMobileStatus("Connected"));
        socket.on("remote:approved", () => setMobileStatus("Connected"));
        socket.on("remote:command", (command) => applyProjectorCommand(command));
        socket.on("remote:state", (state) => {
          if (!state || typeof state !== "object") return;
          for (const [type, payload] of Object.entries(state)) applyProjectorCommand({ type, payload });
        });
        socket.on("remote:disconnected", ({ deviceId, all }: { deviceId?: string; all?: boolean }) => {
          if (all || deviceId === data.deviceId) {
            setMobileStatus("Disconnected");
            stopPhoneMicrophone();
            localStorage.removeItem(DEVICE_KEY);
            socket.disconnect();
          }
        });
        socket.on("remote:closed", () => {
          setMobileStatus("Disconnected");
          stopPhoneMicrophone();
          setError("The connection was closed.");
          localStorage.removeItem(DEVICE_KEY);
        });
        socket.on("remote:error", (payload: { message?: string }) => {
          setMobileStatus("Connection error");
          void payload;
          setError("We couldn't complete the connection.");
        });
        socket.on("disconnect", () => setMobileStatus("Disconnected"));
      };
      await waitForApproval();
    } catch (caught) {
      setMobileStatus("Connection error");
      setError("We couldn't connect the device.");
    } finally {
      if (!paired) pairingAttemptRef.current.delete(attemptKey);
    }
  }, [applyProjectorCommand, connectHostedPhone, stopPhoneMicrophone]);

  useEffect(() => {
    if (!USE_HOSTED_RELAY) return;
    if (linkPairStartedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("remoteSession");
    const token = params.get("remoteToken");
    if (!sessionId || !token) return;
    linkPairStartedRef.current = true;
    queueMicrotask(() => void connectPhoneFromLink(sessionId, token));
  }, [connectPhoneFromLink]);

  useEffect(() => {
    if (!USE_HOSTED_RELAY || desktop) return;
    const raw = localStorage.getItem(DEVICE_KEY);
    if (!raw) return;
    try {
      const credentials = JSON.parse(raw) as { sessionId?: string; deviceId?: string; deviceKey?: string };
      if (!credentials.sessionId || !credentials.deviceKey) return;
      if (USE_HOSTED_RELAY && credentials.deviceId) {
        const { sessionId, deviceId, deviceKey } = credentials;
        const timer = window.setTimeout(() => {
          void connectHostedPhone(sessionId, deviceId, deviceKey)
            .catch((caught: unknown) => {
              setMobileStatus("Connection error");
              setError("We couldn't reconnect the phone.");
            });
        }, 0);
        return () => window.clearTimeout(timer);
      }
      const socket = io({
        auth: { role: "phone", sessionId: credentials.sessionId, deviceKey: credentials.deviceKey },
        reconnection: true,
        reconnectionDelayMax: 5_000,
      });
      socketRef.current = socket;
      socket.on("connect", () => setMobileStatus("Connected"));
      socket.on("remote:connected", () => setMobileStatus("Connected"));
      socket.on("remote:command", (command) => applyProjectorCommand(command));
      socket.on("remote:state", (state) => {
        if (!state || typeof state !== "object") return;
        for (const [type, payload] of Object.entries(state)) applyProjectorCommand({ type, payload });
      });
      socket.on("remote:disconnected", () => {
        setMobileStatus("Disconnected");
        stopPhoneMicrophone();
        localStorage.removeItem(DEVICE_KEY);
      });
      socket.on("remote:closed", () => {
        setMobileStatus("Disconnected");
        stopPhoneMicrophone();
        localStorage.removeItem(DEVICE_KEY);
      });
      socket.on("remote:error", (payload: { message?: string }) => {
        setMobileStatus("Connection error");
        void payload;
        setError("We couldn't reconnect the device.");
      });
    } catch {
      localStorage.removeItem(DEVICE_KEY);
    }
  }, [desktop, applyProjectorCommand, connectHostedPhone, stopPhoneMicrophone]);

  const openScanner = useCallback(async () => {
    setManualPairLink("");
    setScanOpen(true);
    setError("");
  }, []);

  const stopScanner = useCallback(async () => {
    const scanner = scanRef.current;
    scanRef.current = null;
    if (!scanner) return;
    try {
      await scanner.stop();
    } catch (caught) {
      console.warn("The QR scanner was already stopped.", caught);
    }
    try {
      await scanner.clear();
    } catch (caught) {
      console.warn("The QR scanner could not be cleared.", caught);
    }
  }, []);

  useEffect(() => {
    if (!scanOpen) return;
    let cancelled = false;
    void import("html5-qrcode").then(async ({ Html5Qrcode }) => {
      if (cancelled) return;
      const scanner = new Html5Qrcode("sermonbridge-qr-reader");
      scanRef.current = scanner;
      try {
        let cameraId: string | undefined;
        try {
          const cameras = await Html5Qrcode.getCameras();
          cameraId = cameras.find((camera) =>
            /back|rear|environment/i.test(`${camera.label} ${camera.id}`),
          )?.id ?? cameras[0]?.id;
        } catch {
          cameraId = undefined;
        }
        await scanner.start(
          cameraId ? { deviceId: { exact: cameraId } } : { facingMode: "environment" },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          async (text) => {
            try {
              const url = new URL(text);
              const sessionId = url.searchParams.get("remoteSession");
              const token = url.searchParams.get("remoteToken");
              if (!sessionId || !token) throw new Error("This QR code is not a Sermon Bridge pairing code.");
              await stopScanner();
              setScanOpen(false);
              await connectPhoneFromLink(sessionId, token);
            } catch (caught) {
              setError("We couldn't read the connection code.");
            }
          },
          () => undefined,
        );
      } catch (caught) {
        setError("Please allow camera access to scan the connection code.");
      }
    });
    return () => {
      cancelled = true;
      void stopScanner();
    };
  }, [scanOpen, connectPhoneFromLink, stopScanner]);

  const closeScanner = useCallback(() => {
    void stopScanner();
    setScanOpen(false);
  }, [stopScanner]);

  const toggleMicrophone = useCallback(async () => {
    if (micActive) {
      stopPhoneMicrophone();
      setMobileStatus("Connected");
      return;
    }
    try {
      const credentials = phoneCredentialsRef.current;
      if (USE_HOSTED_RELAY && !credentials) throw new Error("Remote connection is not ready.");
      const iceServers = USE_HOSTED_RELAY && credentials
        ? await getIceServers(credentials.sessionId, "phone", credentials.deviceKey, credentials.deviceId)
        : await getIceServers("", "phone", "");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      mediaStreamRef.current = stream;
      const peer = new RTCPeerConnection({
        iceServers,
      });
      peerRef.current = peer;
      stream.getTracks().forEach((track) => peer.addTrack(track, stream));
      peer.onicecandidate = (event) => {
        if (event.candidate && USE_HOSTED_RELAY) {
          const credentials = phoneCredentialsRef.current;
          if (credentials) {
            void sendHostedSignal(
              credentials.sessionId,
              "phone",
              credentials.deviceKey,
              credentials.deviceId,
              "ice",
              event.candidate.toJSON(),
            );
          }
        } else if (event.candidate && pcSocketIdRef.current) {
          socketRef.current?.emit("webrtc:ice", { targetSocketId: pcSocketIdRef.current, candidate: event.candidate });
        }
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") setMicActive(true);
      };
      const socket = socketRef.current;
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (USE_HOSTED_RELAY) {
        const credentials = phoneCredentialsRef.current;
        if (!credentials) throw new Error("Remote connection is not ready.");
        await sendHostedSignal(
          credentials.sessionId,
          "phone",
          credentials.deviceKey,
          credentials.deviceId,
          "offer",
          peer.localDescription,
        );
      } else if (socket && pcSocketIdRef.current) {
        socket.emit("webrtc:offer", { targetSocketId: pcSocketIdRef.current, description: peer.localDescription });
      } else {
        throw new Error("Remote connection is not ready.");
      }
      setMicActive(true);
    } catch (caught) {
      setError("Please allow microphone access to continue.");
    }
  }, [micActive, sendHostedSignal, stopPhoneMicrophone]);

  useEffect(() => {
    if (USE_HOSTED_RELAY) return;
    const socket = socketRef.current;
    if (!socket) return;
    socket.on("webrtc:answer", async ({ description }: { description: RTCSessionDescriptionInit }) => {
      await peerRef.current?.setRemoteDescription(description);
    });
    socket.on("webrtc:ice", async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
      await peerRef.current?.addIceCandidate(candidate);
    });
  }, [mobileStatus]);

  const toggleMute = useCallback(() => {
    mediaStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = micMuted; });
    setMicMuted((current) => !current);
  }, [micMuted]);

  const disconnectPhone = useCallback(() => {
    const credentials = phoneCredentialsRef.current;
    if (USE_HOSTED_RELAY && credentials) {
      void remoteApiRequest("/api/remote/disconnect", credentials.deviceKey, {
        sessionId: credentials.sessionId,
        deviceId: credentials.deviceId,
      }).catch((caught: unknown) => {
        setError("We couldn't disconnect this phone.");
      });
    } else {
      socketRef.current?.emit("remote:disconnect-self");
    }
    socketRef.current?.disconnect();
    hostedRelayRef.current?.close();
    hostedRelayRef.current = null;
    hostedChannelsRef.current.clear();
    stopPhoneMicrophone();
    setMobileStatus("Disconnected");
    phoneCredentialsRef.current = null;
    localStorage.removeItem(DEVICE_KEY);
  }, [stopPhoneMicrophone]);

  if (!USE_HOSTED_RELAY) return null;

  return (
    <>
      {desktop ? (
        <button
          type="button"
          onClick={openPcPairing}
          className="hidden h-10 items-center gap-2 rounded-full border border-[var(--app-border)] bg-[var(--app-surface)] px-3 text-[10px] font-semibold text-[var(--app-muted)] transition hover:bg-[var(--app-surface-muted)] lg:inline-flex"
        >
          <Smartphone className="h-4 w-4" />
          Connect Phone
        </button>
      ) : (
        mobileStatus === "Disconnected" ? (
          <button
            type="button"
            onClick={openScanner}
            aria-label="Scan to Connect"
            title="Scan to Connect"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--app-border)] bg-[var(--app-surface)] px-0 text-[10px] font-semibold text-[var(--app-muted)] sm:h-10 sm:w-auto sm:gap-2 sm:px-3"
          >
            <QrCode className="h-4 w-4" />
            <span className="hidden sm:inline">Scan to Connect</span>
          </button>
        ) : (
          <div
            title={error || mobileStatus}
            className="flex items-center gap-1 rounded-full border border-[var(--app-border)] bg-[var(--app-surface)] p-1 text-[10px] font-semibold text-[var(--app-muted)]"
          >
            <span className={`ml-2 h-2 w-2 rounded-full ${mobileStatus === "Connected" ? "bg-green-600" : "bg-amber-500"}`} />
            {mobileStatus === "Connected" ? (
              <Link
                href="/live"
                aria-label="Open Live Sermon on this phone"
                title="Start a live sermon on this phone"
                className="inline-flex h-8 items-center gap-1 rounded-full px-2 text-[#17352b] hover:bg-[var(--app-surface-muted)]"
              >
                <Play className="h-3.5 w-3.5" />
                <span className="hidden min-[400px]:inline">Live</span>
              </Link>
            ) : (
              <span className="max-w-[92px] truncate">{mobileStatus}</span>
            )}
            {mobileStatus === "Connected" && (
              <>
                <button type="button" onClick={toggleMute} disabled={!micActive} aria-label={micMuted ? "Unmute microphone" : "Mute microphone"} className="grid h-8 w-8 place-items-center rounded-full">
                  {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
                <button type="button" onClick={toggleMicrophone} aria-label={micActive ? "Stop microphone" : "Start microphone"} className="grid h-8 w-8 place-items-center rounded-full">
                  {micActive ? <PhoneOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
                <button type="button" onClick={disconnectPhone} aria-label="Disconnect phone" className="grid h-8 w-8 place-items-center rounded-full">
                  <Unplug className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        )
      )}

      {modalOpen && desktop && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-[#10251e]/70 p-4" role="dialog" aria-modal="true" aria-label="Connect a phone">
          <div className="w-full max-w-[620px] rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-5 text-[var(--app-foreground)] shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="editorial-heading text-xl">Connect Phone</h2>
                <p className="mt-1 text-xs text-[var(--app-muted)]">{status}</p>
              </div>
              <button type="button" onClick={closePcModal} aria-label="Close connection panel" className="grid h-9 w-9 place-items-center rounded-full border border-[var(--app-border)]">
                <X className="h-4 w-4" />
              </button>
            </div>
            {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 px-3 py-2 text-xs text-red-700">{error}</p>}
            <div className="mt-5 grid gap-5 sm:grid-cols-[240px_1fr]">
              <div className="grid min-h-[240px] place-items-center rounded-xl border border-[var(--app-border)] bg-white p-3">
                {qrDataUrl ? <Image src={qrDataUrl} alt="QR code for pairing a phone" width={220} height={220} unoptimized className="h-[220px] w-[220px]" /> : <QrCode className="h-10 w-10 text-slate-400" />}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Users className="h-4 w-4" />
                  {devices.filter((device) => device.status === "connected").length} connected
                </div>
                <div className="mt-3 space-y-2">
                  {devices.map((device) => (
                    <div key={device.id} className="flex items-center gap-2 rounded-lg border border-[var(--app-border)] px-3 py-2">
                      {device.status === "connected" ? <Check className="h-4 w-4 text-green-600" /> : <QrCode className="h-4 w-4 text-amber-600" />}
                      <span className="min-w-0 flex-1 truncate text-xs">{device.name}</span>
                      <span className="text-[10px] capitalize text-[var(--app-muted)]">{device.status.replace("_", " ")}</span>
                      {device.status === "awaiting_approval" && (
                        <button type="button" onClick={() => approveDevice(device.id)} aria-label={`Approve ${device.name}`} className="grid h-8 w-8 place-items-center rounded-full border border-green-600 text-green-700">
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {device.status !== "disconnected" && (
                        <button type="button" onClick={() => disconnectDevice(device.id)} aria-label={`Disconnect ${device.name}`} className="grid h-8 w-8 place-items-center rounded-full border border-[var(--app-border)]">
                          <Unplug className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {device.status === "disconnected" && (
                        <button type="button" onClick={() => deleteDevice(device.id)} aria-label={`Delete ${device.name}`} className="grid h-8 w-8 place-items-center rounded-full border border-red-300 text-red-700">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  {devices.length === 0 && <p className="text-xs text-[var(--app-muted)]">No devices detected yet.</p>}
                </div>
                {devices.length > 0 && (
                  <button type="button" onClick={disconnectAll} className="mt-3 inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--app-border)] px-3 text-xs font-semibold">
                    <PhoneOff className="h-4 w-4" /> Disconnect all
                  </button>
                )}
                <button type="button" onClick={refreshPairingCode} className="mt-3 block h-9 rounded-lg border border-[var(--app-border)] px-3 text-xs font-semibold">
                  Create a code for another phone
                </button>
              </div>
            </div>
            {pairLink && <details className="mt-4 text-[10px] text-[var(--app-muted)]"><summary>Pairing link</summary><p className="mt-2 break-all">{pairLink}</p></details>}
          </div>
        </div>
      )}

      {scanOpen && !desktop && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-[#10251e]/85 p-4" role="dialog" aria-modal="true" aria-label="Scan pairing QR code">
          <div className="w-full max-w-[420px] rounded-2xl bg-white p-4 text-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Scan to Connect</h2>
              <button type="button" onClick={closeScanner} aria-label="Close scanner" className="grid h-9 w-9 place-items-center rounded-full border"><X className="h-4 w-4" /></button>
            </div>
            <div id="sermonbridge-qr-reader" className="mt-3 min-h-[260px] overflow-hidden rounded-xl" />
            <div className="mt-3">
              <label className="block text-xs font-semibold text-slate-600">
                Or paste the connection link
                <input
                  value={manualPairLink}
                  onChange={(event) => setManualPairLink(event.target.value)}
                  placeholder="Paste the Sermon Bridge connection link"
                  className="mt-2 h-11 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal"
                />
              </label>
              <button
                type="button"
                disabled={!manualPairLink.trim()}
                onClick={() => {
                  try {
                    const url = new URL(manualPairLink.trim());
                    const sessionId = url.searchParams.get("remoteSession");
                    const token = url.searchParams.get("remoteToken");
                    if (!sessionId || !token) throw new Error("Invalid pairing link");
                    setScanOpen(false);
                    void stopScanner();
                    void connectPhoneFromLink(sessionId, token);
                  } catch {
                    setError("We couldn't read the connection link.");
                  }
                }}
                className="mt-2 h-10 w-full rounded-lg bg-[#17352b] text-xs font-semibold text-white disabled:opacity-50"
              >
                Connect
              </button>
            </div>
            {error && <p role="alert" className="mt-3 text-xs text-red-700">{error}</p>}
          </div>
        </div>
      )}

    </>
  );
}
