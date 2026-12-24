import {
  CLEAR_SONG_COMMAND,
  isSong,
  SONG_COMMAND,
  SONG_SLIDE_COMMAND,
  SONG_SPEECH_COMMAND,
} from "./song-presentation.mjs";

const MAX_SONG_SLIDE_INDEX = 10_000;

function isValidSlideIndex(value) {
  return Number.isInteger(value) && value >= 0 && value <= MAX_SONG_SLIDE_INDEX;
}

export function isRemoteSongCommand(command) {
  if (!command || typeof command !== "object") return false;
  const payload = command.payload;

  if (command.type === CLEAR_SONG_COMMAND) {
    return payload === undefined || payload === null;
  }
  if (command.type === SONG_SPEECH_COMMAND) {
    return typeof payload === "string" && payload.length <= 4_000;
  }
  if (command.type !== SONG_COMMAND && command.type !== SONG_SLIDE_COMMAND) {
    return false;
  }
  if (command.type === SONG_SLIDE_COMMAND && isValidSlideIndex(payload)) {
    return true;
  }
  if (!payload || typeof payload !== "object") return false;

  const songPayload = payload;
  return isSong(songPayload.song) && isValidSlideIndex(songPayload.slideIndex);
}
