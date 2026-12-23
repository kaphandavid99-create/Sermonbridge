export const SONG_STORAGE_KEY = "sermonbridge-songs";
export const CURRENT_SONG_STORAGE_KEY = "sermonbridge-current-song";
export const SELECTED_SONG_STORAGE_KEY = "sermonbridge-selected-song";

export const SONG_COMMAND = "song";
export const SONG_SLIDE_COMMAND = "song-slide";
export const CLEAR_SONG_COMMAND = "clear-song";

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
