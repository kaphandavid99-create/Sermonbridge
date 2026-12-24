function getWords(text) {
  return [...text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)].map((match) => ({
    value: match[0]
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/’/g, "'"),
    end: match.index + match[0].length,
  }));
}

export function normalizeTranscriptForDuplicate(text) {
  return getWords(text).map((word) => word.value).join(" ");
}

export function removeTranscriptOverlap(previousText, nextText) {
  const repeatedPrefix = removeTranscriptPrefix(previousText, nextText);
  if (repeatedPrefix !== null) return repeatedPrefix;
  const previous = getWords(previousText);
  const next = getWords(nextText);
  if (previous.length === 0 || next.length === 0) return null;

  const maximumOverlap = Math.min(previous.length, next.length);
  for (let overlap = maximumOverlap; overlap > 0; overlap -= 1) {
    const matches = previous
      .slice(-overlap)
      .every((word, index) => word.value === next[index].value);
    if (!matches) continue;

    if (overlap === next.length) return previousText.trim();
    const remainder = nextText
      .slice(next[overlap - 1].end)
      .replace(/^[\s,;:!?—-]+/u, "")
      .trim();
    return remainder;
  }

  return null;
}

export function mergeTranscriptChunks(previousText, nextText) {
  const nonOverlappingText = removeTranscriptOverlap(previousText, nextText);
  if (nonOverlappingText !== null) {
    return nonOverlappingText
      ? `${previousText.trimEnd()} ${nonOverlappingText}`
      : previousText.trim();
  }
  return `${previousText.trimEnd()} ${nextText.trimStart()}`;
}

export function removeTranscriptPrefix(previousText, nextText) {
  const previous = getWords(previousText);
  const next = getWords(nextText);
  if (previous.length === 0 || next.length === 0) return null;

  const sharedPrefixLength = Math.min(previous.length, next.length);
  const sharesPrefix = previous
    .slice(0, sharedPrefixLength)
    .every((word, index) => word.value === next[index].value);
  if (!sharesPrefix) return null;
  if (next.length <= previous.length) return "";

  return nextText
    .slice(next[previous.length - 1].end)
    .replace(/^[\s,;:!?—-]+/u, "")
    .trim();
}
