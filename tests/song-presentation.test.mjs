import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSongSlides,
  isSong,
  parseSongLyrics,
} from "../lib/song-presentation.mjs";

test("builds professional four-line song slides", () => {
  const song = {
    id: "song-1",
    title: "Amazing Grace",
    author: "John Newton",
    key: "G",
    sections: [{
      id: "verse-1",
      type: "verse",
      label: "Verse 1",
      lines: ["Line 1", "Line 2", "Line 3", "Line 4", "Line 5"],
    }],
  };
  assert.equal(isSong(song), true);
  assert.deepEqual(buildSongSlides(song).map((slide) => slide.lines), [
    ["Line 1", "Line 2", "Line 3", "Line 4"],
    ["Line 5"],
  ]);
});

test("parses lyrics while ignoring empty lines", () => {
  assert.deepEqual(parseSongLyrics("First line\r\n\r\nSecond line"), [
    "First line",
    "Second line",
  ]);
});

test("rejects incomplete songs", () => {
  assert.equal(isSong({
    id: "song-1",
    title: "Incomplete",
    author: "",
    key: "",
    sections: [{ id: "verse-1", type: "verse", label: "Verse 1", lines: [42] }],
  }), false);
});
