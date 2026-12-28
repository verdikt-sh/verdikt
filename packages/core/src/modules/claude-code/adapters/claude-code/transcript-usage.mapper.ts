import type { MessageUsage } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { z } from "zod";

const count = z.number().int().nonnegative();

const usageLineSchema = z.object({
  type: z.literal("assistant"),
  message: z.object({
    id: z.string().min(1),
    usage: z.object({ input_tokens: count, output_tokens: count }),
  }),
});

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function messageUsageOf(line: string): MessageUsage | null {
  const usage = usageLineSchema.safeParse(parsed(line));
  if (!usage.success) {
    return null;
  }
  const { id, usage: tokens } = usage.data.message;
  return {
    messageId: id,
    tokens: tokens.input_tokens + tokens.output_tokens,
  };
}
