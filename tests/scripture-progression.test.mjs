import test from "node:test";
import assert from "node:assert/strict";
import { hasHeardVerseEnding } from "../lib/scripture-progression.mjs";

test("only advances when the exact verse ending is heard", () => {
  assert.equal(hasHeardVerseEnding("the beginning was the word", "In the beginning was the Word"), true);
  assert.equal(hasHeardVerseEnding("the word", "In the beginning was the Word"), true);
  assert.equal(hasHeardVerseEnding("in the beginning was", "In the beginning was the Word"), false);
  assert.equal(hasHeardVerseEnding("the word was with God", "In the beginning was the Word"), false);
});

test("normalizes punctuation and accents for speech matching", () => {
  assert.equal(hasHeardVerseEnding("et la lumière brille!", "Et la lumière brille."), true);
});
