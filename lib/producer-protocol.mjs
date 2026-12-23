export const PRODUCER_MANUAL_STORAGE_KEY = "setting-producer-manual";
export const PRODUCER_CANDIDATE_EVENT = "scripture-candidate";

export function readProducerManualMode(storage) {
  try {
    return storage?.getItem(PRODUCER_MANUAL_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function isProducerScriptureCandidate(value) {
  if (!value || typeof value !== "object") return false;
  const candidate = value;
  const reference = candidate.reference;
  const verses = candidate.verses;
  return Boolean(reference) &&
    typeof reference === "object" &&
    typeof reference.normalized === "string" &&
    reference.normalized.length <= 160 &&
    typeof candidate.translation === "string" &&
    candidate.translation.length <= 80 &&
    Array.isArray(verses) &&
    verses.length > 0 &&
    verses.length <= 200 &&
    verses.every((verse) =>
      Boolean(verse) &&
      typeof verse === "object" &&
      typeof verse.verse_number === "number" &&
      typeof verse.content === "string" &&
      verse.content.length <= 10_000,
    );
}
