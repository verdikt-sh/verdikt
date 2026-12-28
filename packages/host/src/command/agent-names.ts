import type { ReadingHost } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import type { Agent } from "@repo/sdk";
import { defaultAgentAmong } from "@repo/sdk/default-agent";

const LIST = "verdikt agent list";

export async function defaultAgentOf(
  host: ReadingHost,
  agents: readonly Pick<Agent, "id">[],
): Promise<string | null> {
  const [{ defaultAgent }, looked] = await Promise.all([
    host.preference.get(),
    Promise.all(
      agents.map(async ({ id }) => {
        const { installation } = await host.agentProvider.find({ agent: id });
        return { id, isMissing: installation === null };
      }),
    ),
  ]);
  return defaultAgentAmong(looked, defaultAgent) ?? agents[0]?.id ?? null;
}

export async function agentNamed(
  host: ReadingHost,
  word: string | null,
): Promise<Agent> {
  const { agents } = await host.agentProvider.list();
  const said = word?.toLowerCase() ?? (await defaultAgentOf(host, agents));
  const found = agents.find(({ id, label, shortLabel }) =>
    [id, label, shortLabel].some((name) => name.toLowerCase() === said),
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

export function modelsCommandOf({ id }: Pick<Agent, "id">): string {
  return `verdikt agent models --agent ${id}`;
}
