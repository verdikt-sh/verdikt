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

export async function accountsAgentNamed(
  host: ReadingHost,
  word: string | null,
): Promise<string> {
  const { id, label, capabilities } = await agentNamed(host, word);
  if (!capabilities.includes("accounts")) {
    throw mistyped(`${label} takes no other account.`, LIST);
  }
  return id;
}

export function modelsCommandOf({
  id,
  startsByDefault,
}: Pick<Agent, "id" | "startsByDefault">): string {
  return startsByDefault
    ? "verdikt agent models"
    : `verdikt agent models --agent ${id}`;
}
