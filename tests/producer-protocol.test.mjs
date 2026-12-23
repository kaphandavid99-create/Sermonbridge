import test from "node:test";
import assert from "node:assert/strict";
import { isProducerScriptureCandidate } from "../lib/producer-protocol.mjs";

test("producer candidate validation accepts a complete scripture match", () => {
  assert.equal(isProducerScriptureCandidate({
    reference: { normalized: "John 1:1" },
    translation: "WEB",
    verses: [{ verse_number: 1, content: "In the beginning was the Word." }],
  }), true);
});

test("producer candidate validation rejects incomplete scripture matches", () => {
  assert.equal(isProducerScriptureCandidate({
    reference: { normalized: "John 1:1" },
    translation: "WEB",
    verses: [],
  }), false);
  assert.equal(isProducerScriptureCandidate({
    reference: { normalized: "John 1:1" },
    translation: "WEB",
    verses: [{ verse_number: 1, content: 42 }],
  }), false);
});
