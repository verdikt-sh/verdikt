import type { ClosingMessageReading } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { z } from "zod";

const closingMessageSchema = z.object({
  reply: z.string(),
  outputs: z.record(z.string(), z.string().nullable()),
});

export function skillPromptOf({
  prompt,
  skillFile,
}: {
  prompt: string;
  skillFile: string;
}): string {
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
