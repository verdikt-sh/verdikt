import type { Agent, AgentCapability } from "@repo/sdk";

const LIMITS: readonly { capability: AgentCapability; text: string }[] = [
  { capability: "skills", text: "its skills are not listed" },
  { capability: "locks-folder", text: "no picked-up tasks" },
  { capability: "accounts", text: "one account" },
];

export function agentLimitsOf({ capabilities }: Agent): string | null {
  const limits = LIMITS.filter(
    ({ capability }) => !capabilities.includes(capability),
  ).map(({ text }) => text);
  return limits.length === 0 ? null : `In Verdikt: ${limits.join(", ")}.`;
}
