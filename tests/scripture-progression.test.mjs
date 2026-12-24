import test from "node:test";
import assert from "node:assert/strict";
import {
  getVerseReference,
  getNextVerseReference,
  hasHeardVerseEnding,
  parseVerseNavigationCommand,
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

test("builds a reference for a requested verse in the current chapter", () => {
  assert.equal(getVerseReference("John 3:16-17", 21), "John 3:21");
  assert.equal(getVerseReference("John 3", 21), null);
  assert.equal(getVerseReference("John 3:16", 0), null);
});

test("recognizes spoken next-verse commands", () => {
  assert.deepEqual(parseVerseNavigationCommand("Show me the next verse, please"), {
    type: "next",
  });
  assert.deepEqual(parseVerseNavigationCommand("next vers"), {
    type: "next",
  });
  assert.deepEqual(parseVerseNavigationCommand("prochain verset"), {
    type: "next",
  });
});

test("recognizes spoken verse numbers in digits and words", () => {
  assert.deepEqual(parseVerseNavigationCommand("go to verse 17"), {
    type: "verse",
    verseNumber: 17,
  });
  assert.deepEqual(parseVerseNavigationCommand("show me verse twenty one"), {
    type: "verse",
    verseNumber: 21,
  });
  assert.deepEqual(parseVerseNavigationCommand("17"), {
    type: "verse",
    verseNumber: 17,
  });
  assert.deepEqual(parseVerseNavigationCommand("verset numéro quinze"), {
    type: "verse",
    verseNumber: 15,
  });
  assert.equal(parseVerseNavigationCommand("the verse is important"), null);
});
