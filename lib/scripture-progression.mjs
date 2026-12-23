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

function editDistance(left, right) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    for (let index = 0; index < current.length; index += 1) previous[index] = current[index];
  }
  return previous[right.length];
}

function wordsMatch(left, right) {
  if (left === right) return true;
  if (left.length < 4 || right.length < 4) return false;
  return editDistance(left, right) <= 1;
}

export function hasHeardVerseEnding(transcript, verseContent) {
  const heard = normalizeWords(transcript);
  const verse = normalizeWords(verseContent);
  if (heard.length === 0 || verse.length === 0) return false;

  const endingLength = Math.min(6, verse.length);
  const ending = verse.slice(-endingLength);
  const searchable = heard.slice(-(endingLength + 2));
  if (
    heard.at(-1) === verse.at(-1) &&
    (verse.at(-1).length >= 4 || heard.length <= 3)
  ) return true;
  if (containsSequence(searchable, ending)) return true;

  const requiredMatches = Math.ceil(ending.length * 0.75);
  for (let start = 0; start <= searchable.length - ending.length; start += 1) {
    const candidate = searchable.slice(start, start + ending.length);
    const matches = ending.filter((word, index) => wordsMatch(word, candidate[index])).length;
    if (matches >= requiredMatches && wordsMatch(ending.at(-1), candidate.at(-1))) return true;
  }
  return false;
}

export function getNextVerseReference(normalizedReference, verseNumber) {
  const match = String(normalizedReference ?? "").trim()
    .match(/^(.+?)\s+(\d+):(\d+)(?:-\d+)?$/);
  if (!match) return null;
  const book = match[1].trim();
  const chapter = Number(match[2]);
  const currentVerse = Number(verseNumber);
  if (!book || !Number.isInteger(chapter) || !Number.isInteger(currentVerse)) return null;
  return `${book} ${chapter}:${currentVerse + 1}`;
}
