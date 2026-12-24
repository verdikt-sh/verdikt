import { z } from "zod";

export type TranscriptMessage =
  | { from: "user" }
  | { from: "assistant"; text: string | null };

const messageLineSchema = z.object({
  type: z.enum(["user", "assistant"]),
  isSidechain: z.boolean().optional(),
  message: z.object({ content: z.unknown() }),
});

const textBlocksSchema = z.array(
  z.looseObject({ type: z.string(), text: z.string().optional() }),
);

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
  const blocks = textBlocksSchema.safeParse(read.data.message.content);
  return {
    from: "assistant",
    text: blocks.success
      ? (blocks.data.findLast(({ type }) => type === "text")?.text ?? null)
      : null,
  };
}
