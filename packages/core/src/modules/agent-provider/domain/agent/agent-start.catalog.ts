import type { AgentStart } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { z } from "zod";

const givenServersSchema = z.object({
  mcpServers: z.record(
    z.string(),
    z.object({
      url: z.string(),
      headers: z.object({ Authorization: z.string() }).partial().default({}),
    }),
  ),
});

const BEARER_VARIABLE = /^Bearer \$\{(?<variable>\w+)\}$/u;

export interface GivenMcpServer {
  name: string;
  url: string;
  tokenVariable: string | null;
}

export function mcpServersIn(config: string): GivenMcpServer[] {
  const { mcpServers } = givenServersSchema.parse(JSON.parse(config));
  return Object.entries(mcpServers).map(([name, { url, headers }]) => ({
    name,
    url,
    tokenVariable:
      BEARER_VARIABLE.exec(headers.Authorization ?? "")?.groups?.variable ??
      null,
  }));
}

export function skillPromptOf({
  prompt,
  skillFile,
}: {
  prompt: string;
  skillFile: string | null;
}): string {
  if (skillFile === null) {
    return prompt;
  }
  const call = prompt.split(/\s/u, 1)[0] ?? "";
  return `Follow the skill ${call}: its instructions are in ${skillFile}. Read that file first, then do what it says with what follows.\n\n${prompt}`;
}

const REPLACES_EARLIER_ORDERS =
  "What this conversation was told before about how a step ends and records its outputs, a closing JSON message included, no longer applies. What follows replaces it.";

export function promptWithStepInstructionOf({
  prompt,
  stepInstruction,
}: Pick<AgentStart, "prompt" | "stepInstruction">): string | null {
  return prompt === null || stepInstruction === null
    ? prompt
    : `${REPLACES_EARLIER_ORDERS}\n\n${stepInstruction}\n\n${prompt}`;
}
