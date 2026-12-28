export interface LookedForAgent {
  id: string;
  isMissing: boolean;
}

export function defaultAgentAmong(
  agents: readonly LookedForAgent[],
  chosen: string | null,
): string | null {
  const usable = agents.filter(({ isMissing }) => !isMissing);
  return (usable.find(({ id }) => id === chosen) ?? usable[0])?.id ?? null;
}
