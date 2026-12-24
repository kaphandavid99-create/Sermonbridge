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
