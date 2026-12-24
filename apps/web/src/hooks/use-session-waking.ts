import { create } from "zustand";

type SessionWakingState = { waking: ReadonlySet<string> };

const LONGEST_FIRST_DRAWING_MS = 10_000;

const useSessionWakingStore = create<SessionWakingState>()(() => ({
  waking: new Set(),
}));

const ends = new Map<string, ReturnType<typeof setTimeout>>();

function forgetEnd(sessionId: string): void {
  clearTimeout(ends.get(sessionId));
  ends.delete(sessionId);
}

export function startWaking(sessionId: string): void {
  forgetEnd(sessionId);
  useSessionWakingStore.setState(({ waking }) =>
    waking.has(sessionId) ? {} : { waking: new Set(waking).add(sessionId) },
  );
}

export function endWaking(sessionId: string): void {
  forgetEnd(sessionId);
  useSessionWakingStore.setState(({ waking }) =>
    waking.has(sessionId)
      ? { waking: new Set([...waking].filter((id) => id !== sessionId)) }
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
