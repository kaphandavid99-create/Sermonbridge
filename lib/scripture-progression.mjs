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
  const currentVerse = Number(verseNumber);
  if (!Number.isInteger(currentVerse) || currentVerse < 1) return null;
  return getVerseReference(normalizedReference, currentVerse + 1);
}

export function getVerseReference(normalizedReference, verseNumber) {
  const match = String(normalizedReference ?? "").trim()
    .match(/^(.+?)\s+(\d+):(\d+)(?:-\d+)?$/);
  if (!match) return null;
  const book = match[1].trim();
  const chapter = Number(match[2]);
  const requestedVerse = Number(verseNumber);
  if (
    !book ||
    !Number.isInteger(chapter) ||
    chapter < 1 ||
    !Number.isInteger(requestedVerse) ||
    requestedVerse < 1
  ) return null;
  return `${book} ${chapter}:${requestedVerse}`;
}

const verseNumberWords = new Map([
  ["one", 1], ["un", 1], ["une", 1],
  ["two", 2], ["deux", 2],
  ["three", 3], ["trois", 3],
  ["four", 4], ["quatre", 4],
  ["five", 5], ["cinq", 5],
  ["six", 6],
  ["seven", 7], ["sept", 7],
  ["eight", 8], ["huit", 8],
  ["nine", 9], ["neuf", 9],
  ["ten", 10], ["dix", 10],
  ["eleven", 11], ["onze", 11],
  ["twelve", 12], ["douze", 12],
  ["thirteen", 13], ["treize", 13],
  ["fourteen", 14], ["quatorze", 14],
  ["fifteen", 15], ["quinze", 15],
  ["sixteen", 16], ["seize", 16],
  ["seventeen", 17],
  ["eighteen", 18],
  ["nineteen", 19],
  ["twenty", 20], ["vingt", 20],
  ["thirty", 30], ["trente", 30],
  ["forty", 40], ["quarante", 40],
  ["fifty", 50], ["cinquante", 50],
  ["sixty", 60], ["soixante", 60],
  ["seventy", 70],
  ["eighty", 80],
  ["ninety", 90],
]);

function parseSpokenVerseNumber(words, index) {
  const digitMatch = words[index]?.match(/^(\d+)(?:st|nd|rd|th)?$/);
  if (digitMatch) {
    const value = Number(digitMatch[1]);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  const first = verseNumberWords.get(words[index]);
  if (first === undefined) return null;
  if (words[index + 1] === "hundred" && first < 10) {
    let value = first * 100;
    let remainderIndex = index + 2;
    if (words[remainderIndex] === "and") remainderIndex += 1;
    const remainder = verseNumberWords.get(words[remainderIndex]);
    if (remainder !== undefined && remainder < 20) value += remainder;
    else if (remainder !== undefined && remainder % 10 === 0) {
      value += remainder + (verseNumberWords.get(words[remainderIndex + 1]) ?? 0);
    }
    return value;
  }

  if (first >= 20 && first % 10 === 0) {
    let unitIndex = index + 1;
    if (words[unitIndex] === "and" || words[unitIndex] === "et") unitIndex += 1;
    const unit = verseNumberWords.get(words[unitIndex]);
    if (unit !== undefined && unit > 0 && unit < 10) return first + unit;
  }
  if (first === 10) {
    const unit = verseNumberWords.get(words[index + 1]);
    if (unit !== undefined && unit > 10 && unit < 20) return unit;
    if (unit !== undefined && unit > 0 && unit < 10) return first + unit;
  }
  return first;
}

export function parseVerseNavigationCommand(transcript) {
  const words = String(transcript ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];
  const isVerseWord = (word) =>
    word === "vers" ||
    word === "verse" ||
    word === "verses" ||
    word === "verset" ||
    word === "versets";

  for (let index = 0; index < words.length - 1; index += 1) {
    if (
      (words[index] === "next" && isVerseWord(words[index + 1])) ||
      ((words[index] === "prochain" || words[index] === "prochaine" ||
        words[index] === "suivant" || words[index] === "suivante") &&
        words[index + 1] === "verset") ||
      (words[index] === "verset" &&
        (words[index + 1] === "suivant" || words[index + 1] === "suivante"))
    ) return { type: "next" };
  }

  for (let index = 0; index < words.length; index += 1) {
    if (!isVerseWord(words[index])) continue;
    const numberIndex = words[index + 1] === "number" || words[index + 1] === "numero"
      ? index + 2
      : index + 1;
    const verseNumber = parseSpokenVerseNumber(words, numberIndex);
    if (verseNumber !== null) return { type: "verse", verseNumber };
  }
  if (words.length === 1) {
    const verseNumber = parseSpokenVerseNumber(words, 0);
    if (verseNumber !== null) return { type: "verse", verseNumber };
  }
  return null;
}
