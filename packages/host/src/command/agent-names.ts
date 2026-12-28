import type { ReadingHost } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import type { Agent } from "@repo/sdk";

const LIST = "verdikt agent list";

export async function agentNamed(
  host: ReadingHost,
  word: string | null,
): Promise<Agent> {
  const { agents } = await host.agentProvider.list();
  const said = word?.toLowerCase() ?? null;
  const found = agents.find(({ id, label, shortLabel, startsByDefault }) =>
    said === null
      ? startsByDefault
      : [id, label, shortLabel].some((name) => name.toLowerCase() === said),
  );
  if (found === undefined) {
    throw mistyped(
      `There is no agent "${word ?? ""}". There are: ${agents.map(({ id }) => id).join(", ")}.`,
      LIST,
    );
  }
  return found;
}

export async function accountsAgentOf(host: ReadingHost): Promise<string> {
  const { agents } = await host.agentProvider.list();
  const found = agents.find(({ capabilities }) =>
    capabilities.includes("accounts"),
  );
  if (found === undefined) {
    throw mistyped("No agent takes several accounts.", LIST);
  }
  return found.id;
}

export function modelsCommandOf({
  id,
  startsByDefault,
}: Pick<Agent, "id" | "startsByDefault">): string {
  return startsByDefault
    ? "verdikt agent models"
    : `verdikt agent models --agent ${id}`;
}
