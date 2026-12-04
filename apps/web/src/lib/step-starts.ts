const listeners = new Set<(sessionId: string) => void>();

export function onStepStartWaiting(
  onWaiting: (sessionId: string) => void,
): () => void {
  listeners.add(onWaiting);
  return () => {
    listeners.delete(onWaiting);
  };
}

export function tellStepStartWaiting(sessionId: string): void {
  for (const waiting of listeners) {
    waiting(sessionId);
  }
}
