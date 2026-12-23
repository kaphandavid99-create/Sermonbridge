function normalizeWords(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function containsSequence(words, sequence) {
  if (sequence.length === 0 || sequence.length > words.length) return false;
  const target = sequence.join(" ");
  for (let index = 0; index <= words.length - sequence.length; index += 1) {
    if (words.slice(index, index + sequence.length).join(" ") === target) return true;
  }
  return false;
}

export function hasHeardVerseEnding(transcript, verseContent) {
  const heard = normalizeWords(transcript);
  const verse = normalizeWords(verseContent);
  if (heard.length === 0 || verse.length === 0) return false;

  const finalWord = verse.at(-1);
  if (heard.at(-1) !== finalWord) return false;
  if (finalWord.length >= 4) return true;

  const endingLength = Math.min(3, verse.length);
  const ending = verse.slice(-endingLength);
  return containsSequence(heard, ending);
}
