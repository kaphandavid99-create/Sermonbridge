import test from "node:test";
import assert from "node:assert/strict";
import {
  getNextVerseReference,
  hasHeardVerseEnding,
} from "../lib/scripture-progression.mjs";

test("only advances when the exact verse ending is heard", () => {
  assert.equal(hasHeardVerseEnding("the beginning was the word", "In the beginning was the Word"), true);
  assert.equal(hasHeardVerseEnding("the word", "In the beginning was the Word"), true);
  assert.equal(hasHeardVerseEnding("in the beginning was", "In the beginning was the Word"), false);
  assert.equal(hasHeardVerseEnding("the word was with God", "In the beginning was the Word"), false);
});

test("normalizes punctuation and accents for speech matching", () => {
  assert.equal(hasHeardVerseEnding("et la lumière brille!", "Et la lumière brille."), true);
});

test("tolerates speech recognition mistakes and trailing praise", () => {
  assert.equal(hasHeardVerseEnding(
    "that whoever believes in him should not perish but have eternal live amen",
    "that whoever believes in him should not perish, but have eternal life.",
  ), true);
});

test("builds the next verse reference from a displayed passage", () => {
  assert.equal(getNextVerseReference("John 3:16", 16), "John 3:17");
  assert.equal(getNextVerseReference("1 John 3:16-17", 17), "1 John 3:18");
  assert.equal(getNextVerseReference("John 3", 16), null);
});
