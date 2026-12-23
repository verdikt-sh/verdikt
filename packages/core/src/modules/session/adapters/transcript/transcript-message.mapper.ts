import type { ConversationMessage } from "@repo/core/modules/session/domain/services/conversation-screen/conversation-screen.domain-service";
import { z } from "zod";

const TAG = "<";

const partSchema = z.object({ type: z.string(), text: z.string().optional() });

const messageLineSchema = z.object({
  type: z.enum(["user", "assistant"]),
  isMeta: z.boolean().nullish(),
  isSidechain: z.boolean().nullish(),
  isCompactSummary: z.boolean().nullish(),
  message: z.object({
    content: z.union([z.string(), z.array(partSchema)]),
  }),
});

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function messageSaidIn(line: string): ConversationMessage | null {
  const read = messageLineSchema.safeParse(parsed(line));
  if (!read.success) {
    return null;
  }
  const { type, isMeta, isSidechain, isCompactSummary, message } = read.data;
  if (isMeta === true || isSidechain === true || isCompactSummary === true) {
    return null;
  }
  const parts =
    typeof message.content === "string"
      ? [message.content]
      : message.content.flatMap((part) =>
          part.type === "text" && part.text !== undefined ? [part.text] : [],
        );
  const text = parts
    .map((part) => part.trim())
    .filter((part) => part !== "" && !(type === "user" && part.startsWith(TAG)))
    .join("\n\n");
  return text === "" ? null : { from: type, text };
}
