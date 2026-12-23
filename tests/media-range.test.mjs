import test from "node:test";
import assert from "node:assert/strict";
import { parseMediaRange } from "../lib/media-range.mjs";

test("parses bounded and open-ended media ranges", () => {
  assert.deepEqual(parseMediaRange("bytes=10-20", 100), { start: 10, end: 20, range: "bytes=10-20" });
  assert.deepEqual(parseMediaRange("bytes=90-", 100), { start: 90, end: 99, range: "bytes=90-99" });
});

test("parses suffix ranges and rejects invalid ranges", () => {
  assert.deepEqual(parseMediaRange("bytes=-10", 100), { start: 90, end: 99, range: "bytes=90-99" });
  assert.equal(parseMediaRange("bytes=100-", 100), null);
  assert.equal(parseMediaRange("items=0-1", 100), null);
});
