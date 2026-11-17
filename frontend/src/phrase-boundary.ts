export function phraseBoundary(text: string, cursor: number) {
  // Scan once: caret movement in a long utterance must stay inexpensive.
  const first = text.search(/\S/),
    end = text.trimEnd().length;
  let nearest: number | null = null,
    distance = Infinity;
  for (const match of text.matchAll(/\s+/g)) {
    const index = match.index!;
    if (index <= first || index + match[0].length >= end) continue;
    const next = Math.abs(index - cursor);
    if (next < distance) {
      nearest = index;
      distance = next;
    }
  }
  return nearest;
}
