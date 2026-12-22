const MAX_DISTANCE = 2;

function distance(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (const [row, letter] of [...from].entries()) {
    const current = [row + 1];
    for (const [column, other] of [...to].entries()) {
      current.push(
        Math.min(
          (previous[column + 1] ?? 0) + 1,
          (current[column] ?? 0) + 1,
          (previous[column] ?? 0) + (letter === other ? 0 : 1),
        ),
      );
    }
    previous = current;
  }
  return previous[to.length] ?? 0;
}

export function closestWord(
  word: string,
  known: readonly string[],
): string | null {
  let best: { word: string; distance: number } | null = null;
  for (const candidate of known) {
    const apart = distance(word, candidate);
    if (apart <= MAX_DISTANCE && (best === null || apart < best.distance)) {
      best = { word: candidate, distance: apart };
    }
  }
  return best?.word ?? null;
}
