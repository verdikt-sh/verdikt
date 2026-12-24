import type { ConversationMessage } from "@repo/core/modules/session/domain/services/conversation-screen/conversation-screen.domain-service";
import { z } from "zod";

export type TranscriptMessage =
  | { from: "user" }
  | { from: "assistant"; text: string | null };

const TAG = "<";

const messageLineSchema = z.object({
  type: z.enum(["user", "assistant"]),
  isMeta: z.boolean().nullish(),
  isSidechain: z.boolean().nullish(),
  isCompactSummary: z.boolean().nullish(),
  message: z.object({ content: z.unknown() }),
});

const partsSchema = z.array(
  z.object({ type: z.string(), text: z.string().optional() }),
);

const contentSchema = z.union([z.string(), partsSchema]);

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function transcriptMessageOf(line: string): TranscriptMessage | null {
  const read = messageLineSchema.safeParse(parsed(line));
  if (!read.success || read.data.isSidechain === true) {
    return null;
  }
  if (read.data.type === "user") {
    return { from: "user" };
  }
  const parts = partsSchema.safeParse(read.data.message.content);
  return {
    from: "assistant",
    text: parts.success
      ? (parts.data.findLast(({ type }) => type === "text")?.text ?? null)
      : null,
  };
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
  const content = contentSchema.safeParse(message.content);
  if (!content.success) {
    return null;
  }
  const said =
    typeof content.data === "string"
      ? [content.data]
      : content.data.flatMap((part) =>
          part.type === "text" && part.text !== undefined ? [part.text] : [],
        );
  const text = said
    .map((part) => part.trim())
    .filter((part) => part !== "" && !(type === "user" && part.startsWith(TAG)))
    .join("\n\n");
  return text === "" ? null : { from: type, text };
}
