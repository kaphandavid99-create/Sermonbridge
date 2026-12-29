import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSongSlides,
  findSongSlideIndexForSpeech,
  getSongSectionStarts,
  hasHeardSongSlide,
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

test("returns direct jump points for song sections", () => {
  const song = {
    id: "song-1",
    title: "Test",
    author: "",
    key: "",
    sections: [
      { id: "verse-1", type: "verse", label: "Verse 1", lines: ["1", "2", "3", "4", "5"] },
      { id: "chorus", type: "chorus", label: "Chorus", lines: ["A", "B"] },
    ],
  };
  assert.deepEqual(getSongSectionStarts(song), [
    { id: "verse-1", label: "Verse 1", slideIndex: 0 },
    { id: "chorus", label: "Chorus", slideIndex: 2 },
  ]);
});

test("detects the next song slide with tolerant speech matching", () => {
  assert.equal(hasHeardSongSlide(
    "the choir sings praise the lord praise the lorde",
    ["Praise the Lord", "Praise the Lord"],
  ), true);
  assert.equal(hasHeardSongSlide(
    "the choir sings praise the lord",
    ["Amazing grace", "How sweet the sound"],
  ), false);
});

test("matches an exact lyric word without requiring an English phrase", () => {
  assert.equal(hasHeardSongSlide("the choir sings amani", ["Amani"]), true);
  assert.equal(hasHeardSongSlide("the choir sings amani", ["Amani ni zawadi"]), true);
});

test("does not auto-advance when speech has no lyric word or matching phrase", () => {
  assert.equal(hasHeardSongSlide("the preacher speaks today", ["Praise the Lord"]), false);
  assert.equal(hasHeardSongSlide(
    "the sermon says the sky is blue",
    ["The Lord is good all the time"],
  ), false);
});

test("recognizes a distinctive longer lyric phrase", () => {
  assert.equal(hasHeardSongSlide(
    "we sing amazing grace how sweet the sound",
    ["Amazing grace how sweet the sound", "That saved a wretch like me"],
  ), true);
});

test("matches lyrics from anywhere on a slide", () => {
  assert.equal(hasHeardSongSlide(
    "we sing i give you all my praise",
    ["O Lord prepare my heart", "I give you all my praise"],
  ), true);
});

test("finds a later song section when the choir skips a slide", () => {
  const slides = [
    { lines: ["Amazing grace", "How sweet"] },
    { lines: ["My chains are gone"] },
    { lines: ["Praise the Lord", "Praise the Lord"] },
  ];
  assert.equal(findSongSlideIndexForSpeech(
    "praise the lord praise the lord",
    slides,
    0,
  ), 2);
});

test("finds a matching slide before the current slide after the song repeats", () => {
  const slides = [
    { lines: ["Amazing grace how sweet the sound"] },
    { lines: ["My chains are gone"] },
    { lines: ["Praise the Lord praise the Lord"] },
  ];
  assert.equal(findSongSlideIndexForSpeech(
    "amazing grace how sweet the sound",
    slides,
    2,
  ), 0);
});

test("does not reselect the currently projected slide", () => {
  const slides = [
    { lines: ["Amazing grace how sweet the sound"] },
    { lines: ["My chains are gone"] },
  ];
  assert.equal(findSongSlideIndexForSpeech(
    "amazing grace how sweet the sound",
    slides,
    0,
  ), -1);
});
