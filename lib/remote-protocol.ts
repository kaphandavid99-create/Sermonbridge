import { isProjectorThemeId, isProjectorTypography } from "@/lib/projector-themes";

export const REMOTE_EVENT_CHANNEL_PREFIX = "sermonbridge:remote:";

export function remoteEventsChannel(sessionId: string) {
  return `${REMOTE_EVENT_CHANNEL_PREFIX}${sessionId}:events`;
}

export function remoteSignalChannel(sessionId: string, deviceId: string) {
  return `${REMOTE_EVENT_CHANNEL_PREFIX}${sessionId}:signal:${deviceId}`;
}

export type RemoteCommand = {
  type: string;
  payload?: unknown;
};

export function isRemoteCommand(value: unknown): value is RemoteCommand {
  if (!value || typeof value !== "object") return false;
  const command = value as { type?: unknown; payload?: unknown };
  const payload = command.payload;
  switch (command.type) {
    case "scripture":
      if (!payload || typeof payload !== "object") return false;
      const scripture = payload as {
        reference?: { normalized?: unknown };
        verses?: unknown;
      };
      return typeof scripture.reference?.normalized === "string" &&
        scripture.reference.normalized.length <= 160 &&
        Array.isArray(scripture.verses) &&
        scripture.verses.length <= 200 &&
        scripture.verses.every((verse) =>
          Boolean(verse) &&
          typeof verse === "object" &&
          typeof (verse as { verse_number?: unknown }).verse_number === "number" &&
          typeof (verse as { content?: unknown }).content === "string" &&
          (verse as { content: string }).content.length <= 10_000,
        );
    case "scripture-scroll":
      return ["up", "down", "top", "bottom"].includes(String(payload));
    case "scripture-position":
      return typeof payload === "number" && Number.isFinite(payload) && payload >= 0 && payload <= 1;
    case "session-start":
      return typeof payload === "string" && payload.length <= 160;
    case "session-stop":
      return typeof payload === "string" && payload.length <= 160;
    case "clear-translations":
    case "clear-media":
      return payload === undefined || payload === null;
    case "translation":
      return typeof payload === "string" && payload.length <= 20_000;
    case "layout":
      return ["sermon", "scripture", "both", "original"].includes(String(payload));
    case "media":
      return typeof payload === "string" && /^[\w-]{1,128}$/.test(payload);
    case "media-playback":
      if (!payload || typeof payload !== "object") return false;
      const playback = payload as { action?: unknown; value?: unknown };
      if (playback.action === "volume") {
        return typeof playback.value === "number" &&
          Number.isFinite(playback.value) &&
          playback.value >= 0 &&
          playback.value <= 1;
      }
      return ["play", "pause", "mute", "unmute"].includes(String(playback.action));
    case "theme":
      return isProjectorThemeId(payload);
    case "typography":
      return isProjectorTypography(payload);
    default:
      return false;
  }
}
