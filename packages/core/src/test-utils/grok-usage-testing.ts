import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { ReplyTokens } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { GrokTokenSourceAdapter } from "@repo/core/modules/grok/adapters/token-source/grok-token-source.adapter";

export const GROK_CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

export function grokTokenSource(): GrokTokenSourceAdapter {
  return new GrokTokenSourceAdapter();
}

export function grokProjectsIn(home: string): string {
  return join(home, "agent-host/projects");
}

export function grokConversationIn(home: string, id: string): string {
  return join(
    home,
    "agent-host/projects/work-repo/agent-transcripts",
    id,
    `${id}.jsonl`,
  );
}

export function grokUsageIn(home: string, id: string): string {
  return join(home, "agent-host/sessions", id, "usage.json");
}

export async function writeGrokUsage(
  home: string,
  turns: readonly unknown[],
): Promise<void> {
  const file = grokUsageIn(home, GROK_CONVERSATION);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(
    file,
    JSON.stringify({ sessionId: GROK_CONVERSATION, turns }),
  );
}

export function grokTurn({ id, at, model, tokens }: ReplyTokens): unknown {
  const counts = {
    inputTokens: tokens.input + tokens.cacheRead + tokens.cacheWriteShort,
    outputTokens: tokens.output,
    cachedReadTokens: tokens.cacheRead,
    cacheCreationTokens: tokens.cacheWriteShort,
    reasoningTokens: 0,
    modelCalls: 1,
  };
  return {
    turnId: id.replace("grok:", ""),
    endedAt: at.toISOString().replace("Z", "+00:00"),
    ...counts,
    primaryModelId: model,
    modelUsage: { [model]: counts },
  };
}

export function writeGrokTurns(
  home: string,
  replies: readonly ReplyTokens[],
): Promise<void> {
  return writeGrokUsage(home, replies.map(grokTurn));
}
