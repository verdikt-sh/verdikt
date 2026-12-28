import type {
  AgentUnattendedRun,
  ClosingMessageReading,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { z } from "zod";

const closingMessageSchema = z.object({
  reply: z.string(),
  outputs: z.record(z.string(), z.string().nullable()),
});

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

const COMMAND_NOTE =
  "Only a question the `verdikt` command puts to the user is answered, in the app: the command waits for the answer.";

export function unattendedInstructionOf(
  {
    instruction,
    requestsFolder,
  }: Pick<AgentUnattendedRun, "instruction" | "requestsFolder">,
  finalMessage: string,
): string {
  const commandNote = requestsFolder === null ? "" : ` ${COMMAND_NOTE}`;
  return `${instruction}\n\nNobody is at the terminal of this run: no one answers a question or an approval. Do the whole step, then end with ${finalMessage}. reply holds your answer to the step: when the step asks for a last line once it is done, that line ends reply. outputs holds a text for each output of the step, or null for one you have no value for. This message alone records the outputs of this run: where the step says to record them with a command, leave that command out, and the step is done without it.${commandNote}`;
}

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

export function closingMessageIn(
  text: string | null,
  agent: string,
): ClosingMessageReading {
  if (text === null) {
    return { message: null, problem: `${agent} wrote no closing message` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { message: null, problem: "the closing message is not JSON" };
  }
  const read = closingMessageSchema.safeParse(parsed);
  return read.success
    ? { message: read.data, problem: null }
    : {
        message: null,
        problem: "the closing message does not follow its schema",
      };
}
