export const SONG_STORAGE_KEY = "sermonbridge-songs";
export const CURRENT_SONG_STORAGE_KEY = "sermonbridge-current-song";
export const SELECTED_SONG_STORAGE_KEY = "sermonbridge-selected-song";

export const SONG_COMMAND = "song";
export const SONG_SLIDE_COMMAND = "song-slide";
export const SONG_SPEECH_COMMAND = "song-speech";
export const CLEAR_SONG_COMMAND = "clear-song";
export const SONG_AUTO_ADVANCE_STORAGE_KEY = "setting-song-auto-advance";

export function isSong(value) {
  if (!value || typeof value !== "object") return false;
  const song = value;
  if (
    typeof song.id !== "string" ||
    typeof song.title !== "string" ||
    typeof song.author !== "string" ||
    typeof song.key !== "string" ||
    !Array.isArray(song.sections)
  ) return false;

  return song.sections.every((section) =>
    Boolean(section) &&
    typeof section === "object" &&
    typeof section.id === "string" &&
    typeof section.type === "string" &&
    typeof section.label === "string" &&
    Array.isArray(section.lines) &&
    section.lines.every((line) => typeof line === "string"),
  );
}

export function parseSongLyrics(text) {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function buildSongSlides(song) {
  if (!isSong(song)) return [];
  const slides = [];

  for (const section of song.sections) {
    const lines = section.lines.map((line) => line.trim()).filter(Boolean);
    for (let index = 0; index < lines.length; index += 4) {
      slides.push({
        id: `${section.id}-${index}`,
        sectionId: section.id,
        sectionType: section.type,
        sectionLabel: section.label,
        lines: lines.slice(index, index + 4),
      });
    }
  }

  return slides;
}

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

export function hasHeardSongSlide(transcript, slideLines) {
  const heard = normalizeWords(transcript);
  const lyrics = normalizeWords((slideLines ?? []).join(" "));
  if (heard.length === 0 || lyrics.length === 0) return false;

  const heardWords = new Set(heard);
  if (lyrics.length === 1 && heardWords.has(lyrics[0])) return true;
  if (lyrics.some((word) => Array.from(word).length >= 4 && heardWords.has(word))) return true;
  if (lyrics.length < 4) return false;

  const targetLength = Math.min(6, lyrics.length);
  const searchable = heard.slice(-(targetLength + 3));

  for (let lyricStart = 0; lyricStart <= lyrics.length - targetLength; lyricStart += 1) {
    const target = lyrics.slice(lyricStart, lyricStart + targetLength);
    const requiredMatches = targetLength === 4 ? targetLength : targetLength - 1;
    for (let start = 0; start <= searchable.length - targetLength; start += 1) {
      const candidate = searchable.slice(start, start + targetLength);
      const matches = target.filter((word, index) => wordsMatch(word, candidate[index])).length;
      if (
        matches >= requiredMatches &&
        wordsMatch(target.at(-2), candidate.at(-2)) &&
        wordsMatch(target.at(-1), candidate.at(-1))
      ) return true;
    }
  }
  return false;
}

export function findSongSlideIndexForSpeech(transcript, slides, currentIndex) {
  if (slides.length === 0) return -1;
  const current = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < slides.length
    ? currentIndex
    : slides.length - 1;
  for (let offset = 1; offset < slides.length; offset += 1) {
    const index = (current + offset) % slides.length;
    if (hasHeardSongSlide(transcript, slides[index]?.lines ?? [])) return index;
  }
  return -1;
}

export function getSongSectionStarts(song) {
  const slides = buildSongSlides(song);
  const sections = [];
  for (const slide of slides) {
    if (!sections.some((section) => section.id === slide.sectionId)) {
      sections.push({
        id: slide.sectionId,
        label: slide.sectionLabel,
        slideIndex: slides.indexOf(slide),
      });
    }
  }
  return sections;
}

export function readStoredSongs(storage) {
  const raw = storage?.getItem(SONG_STORAGE_KEY);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Saved songs have an invalid format.");
  return parsed.filter(isSong);
}

export function writeStoredSongs(storage, songs) {
  storage.setItem(SONG_STORAGE_KEY, JSON.stringify(songs));
}
