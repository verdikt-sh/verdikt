const ASKED_FOR_MS = 5000;

type Asked = { sessionId: string; at: number };

const listeners = new Set<() => void>();

let asked: Asked | null = null;

let dropped: Asked | null = null;

export function askWake(sessionId: string, at: number = Date.now()): void {
  if (dropped?.sessionId === sessionId && at <= dropped.at) {
    return;
  }
  asked = { sessionId, at };
  for (const listener of listeners) listener();
}

export function dropWake(sessionId: string): void {
  dropped = { sessionId, at: Date.now() };
  if (asked?.sessionId === sessionId) {
    asked = null;
  }
}

export function takeWake(sessionId: string): boolean {
  if (asked?.sessionId !== sessionId) {
    return false;
  }
  const { at } = asked;
  asked = null;
  return Date.now() - at <= ASKED_FOR_MS;
}

export function keepWakeOf(sessionId: string | null): void {
  if (asked?.sessionId !== sessionId) {
    asked = null;
  }
}

export function onWakeAsked(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
