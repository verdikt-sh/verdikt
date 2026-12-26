import { create } from "zustand";

type SessionWakingState = { waking: ReadonlyMap<string, number> };

const LONGEST_FIRST_DRAWING_MS = 10_000;

const useSessionWakingStore = create<SessionWakingState>()(() => ({
  waking: new Map(),
}));

const ends = new Map<string, ReturnType<typeof setTimeout>>();

function forgetEnd(sessionId: string): void {
  clearTimeout(ends.get(sessionId));
  ends.delete(sessionId);
}

export function startWaking(sessionId: string): void {
  forgetEnd(sessionId);
  useSessionWakingStore.setState(({ waking }) => ({
    waking: new Map(waking).set(sessionId, performance.now()),
  }));
}

export function endWaking(sessionId: string): void {
  forgetEnd(sessionId);
  useSessionWakingStore.setState(({ waking }) =>
    waking.has(sessionId)
      ? { waking: new Map([...waking].filter(([id]) => id !== sessionId)) }
      : {},
  );
}

export function endWakingAtLatest(sessionId: string): void {
  if (readSessionWaking(sessionId) && !ends.has(sessionId)) {
    ends.set(
      sessionId,
      setTimeout(() => {
        endWaking(sessionId);
      }, LONGEST_FIRST_DRAWING_MS),
    );
  }
}

export function readSessionWaking(sessionId: string): boolean {
  return useSessionWakingStore.getState().waking.has(sessionId);
}

export function useSessionWaking(sessionId: string): boolean {
  return useSessionWakingStore((state) => state.waking.has(sessionId));
}

export function useSessionWokenAt(sessionId: string): number | null {
  return useSessionWakingStore((state) => state.waking.get(sessionId) ?? null);
}
