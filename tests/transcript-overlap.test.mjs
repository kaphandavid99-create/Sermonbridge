import test from "node:test";
import assert from "node:assert/strict";
import {
  mergeTranscriptChunks,
  normalizeTranscriptForDuplicate,
  removeTranscriptOverlap,
  removeTranscriptPrefix,
} from "../lib/transcript-overlap.mjs";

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

test("removes repeated words when the final chunk begins with the fallback's ending", () => {
  assert.equal(removeTranscriptOverlap("and the word", "the word was made flesh"), "was made flesh");
});

test("does not remove unrelated transcript text", () => {
  assert.equal(removeTranscriptPrefix("The Lord is good", "The word is true"), null);
});

test("merges overlapping finalized transcript chunks without repeating their words", () => {
  assert.equal(mergeTranscriptChunks("Jesus loves", "loves us"), "Jesus loves us");
  assert.equal(mergeTranscriptChunks("The Lord is good", "The Lord is good"), "The Lord is good");
  assert.equal(mergeTranscriptChunks("The Lord is good", "The Lord is good forever"), "The Lord is good forever");
});

test("normalizes repeat segments before checking for duplicate recognition", () => {
  assert.equal(normalizeTranscriptForDuplicate("Écoutez bien!"), "ecoutez bien");
  assert.equal(normalizeTranscriptForDuplicate("ecoutez, BIEN."), "ecoutez bien");
});
