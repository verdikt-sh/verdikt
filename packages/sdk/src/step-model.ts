export interface ModelFamily {
  id: string;
  modelPrefixes: readonly string[];
}

export interface WrittenChoice {
  agent: string | null;
  model: string | null;
}

export interface PlayedWith {
  agent: string;
  model: string;
  flowModel: string | null;
}

export interface StepModel {
  model: string;
  leftOut: string | null;
}

export const AGENT_OWN_MODEL = "default";

export function modelOwnerOf(
  model: string,
  agents: readonly ModelFamily[],
): string | null {
  const name = model.toLowerCase();
  return (
    agents.find(({ modelPrefixes }) =>
      modelPrefixes.some((prefix) => name.startsWith(prefix)),
    )?.id ?? null
  );
}

export function isModelOfAnother(
  model: string,
  { agent, agents }: { agent: string; agents: readonly ModelFamily[] },
): boolean {
  const owner = modelOwnerOf(model, agents);
  return owner !== null && owner !== agent;
}

export function stepModelOf(
  step: WrittenChoice,
  { played, agents }: { played: PlayedWith; agents: readonly ModelFamily[] },
): StepModel {
  if (step.agent !== null && step.model !== null) {
    return { model: step.model, leftOut: null };
  }
  const agent = step.agent ?? played.agent;
  const byDefault = agent === played.agent;
  const written = step.model ?? played.flowModel;
  const kept =
    written !== null &&
    (byDefault
      ? !isModelOfAnother(written, { agent, agents })
      : modelOwnerOf(written, agents) === agent);
  if (written !== null && kept) {
    return { model: written, leftOut: null };
  }
  const chosen =
    byDefault && !isModelOfAnother(played.model, { agent, agents });
  return {
    model: chosen ? played.model : AGENT_OWN_MODEL,
    leftOut: step.agent === null ? written : null,
  };
}
