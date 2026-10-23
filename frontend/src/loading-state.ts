const captions = [
  "Одно мгновение.",
  "Ещё чуть-чуть.",
  "Скоро продолжим.",
  "Почти на месте.",
  "Есть минутка выдохнуть.",
];

// One fresh permutation per request, rather than random text on every render.
export function shuffledLoadingCaptions(random = Math.random) {
  const result = [...captions];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function loadingStage(elapsedMs: number, sequence = captions) {
  const elapsed = Math.max(0, elapsedMs);
  const message =
    elapsed < 4000
      ? sequence[0]
      : elapsed < 9000
        ? sequence[1]
        : elapsed < 16000
          ? sequence[2]
          : elapsed < 30000
            ? "Дольше, чем обычно."
            : "Кажется, что-то пошло не так.";
  return { message, recovery: elapsed >= 12000, stalled: elapsed >= 30000 };
}
