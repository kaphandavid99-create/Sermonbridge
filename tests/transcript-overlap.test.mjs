import test from "node:test";
import assert from "node:assert/strict";
import { removeTranscriptPrefix } from "../lib/transcript-overlap.mjs";

test("removes a repeated fallback transcript regardless of case, accents, or punctuation", () => {
  assert.equal(removeTranscriptPrefix("Écoutez bien.", "écoutez bien!"), "");
});

test("keeps only words added when the final transcript extends a fallback", () => {
  assert.equal(
    removeTranscriptPrefix("The Lord is good", "the lord is good, forever."),
    "forever.",
  );
});

test("suppresses a shorter final that is already covered by the fallback", () => {
  assert.equal(removeTranscriptPrefix("The Lord is good", "The Lord"), "");
});

test("does not remove unrelated transcript text", () => {
  assert.equal(removeTranscriptPrefix("The Lord is good", "The word is true"), null);
});
