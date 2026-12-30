export interface Rounds {
  ask: () => void;
  settled: () => Promise<void>;
}

export function roundsOf(
  round: () => Promise<void>,
  signal: AbortSignal,
): Rounds {
  let asked = false;
  let playing: Promise<void> | null = null;

  const play = async (): Promise<void> => {
    while (asked && !signal.aborted) {
      asked = false;
      try {
        await round();
      } catch (error) {
        console.error("Verdikt could not reread what changed.", error);
      }
    }
    playing = null;
  };

  return {
    ask: () => {
      if (signal.aborted) {
        return;
      }
      asked = true;
      playing ??= play();
    },
    settled: () => playing ?? Promise.resolve(),
  };
}
