import test from "node:test";
import assert from "node:assert/strict";
import {
  CLEAR_SONG_COMMAND,
  SONG_COMMAND,
  SONG_SLIDE_COMMAND,
  SONG_SPEECH_COMMAND,
} from "../lib/song-presentation.mjs";
import { isRemoteSongCommand } from "../lib/remote-song-command.mjs";

const song = {
  id: "song-1",
  title: "Amazing Grace",
  author: "John Newton",
  key: "G",
  sections: [{
    id: "verse-1",
    type: "verse",
    label: "Verse 1",
    lines: ["Amazing grace, how sweet the sound"],
  }],
};

test("remote relay accepts full song projection and slide selection commands", () => {
  assert.equal(isRemoteSongCommand({
    type: SONG_COMMAND,
    payload: { song, slideIndex: 0 },
  }), true);
  assert.equal(isRemoteSongCommand({
    type: SONG_SLIDE_COMMAND,
    payload: { song, slideIndex: 2 },
  }), true);
  assert.equal(isRemoteSongCommand({
    type: SONG_SLIDE_COMMAND,
    payload: 2,
  }), true);
});

test("remote relay rejects malformed songs and invalid slide indexes", () => {
  assert.equal(isRemoteSongCommand({
    type: SONG_COMMAND,
    payload: { song: { ...song, sections: "invalid" }, slideIndex: 0 },
  }), false);
  assert.equal(isRemoteSongCommand({
    type: SONG_SLIDE_COMMAND,
    payload: { song, slideIndex: -1 },
  }), false);
  assert.equal(isRemoteSongCommand({
    type: SONG_SLIDE_COMMAND,
    payload: Number.MAX_SAFE_INTEGER,
  }), false);
});

test("remote relay accepts song clearing and bounded speech updates", () => {
  assert.equal(isRemoteSongCommand({ type: CLEAR_SONG_COMMAND }), true);
  assert.equal(isRemoteSongCommand({ type: CLEAR_SONG_COMMAND, payload: "clear" }), false);
  assert.equal(isRemoteSongCommand({ type: SONG_SPEECH_COMMAND, payload: "amazing grace" }), true);
  assert.equal(isRemoteSongCommand({
    type: SONG_SPEECH_COMMAND,
    payload: "x".repeat(4_001),
  }), false);
});
