import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type {
  AgentTokenSource,
  ReplyTokens,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { CodexTokenSourceAdapter } from "@repo/core/modules/codex/adapters/token-source/codex-token-source.adapter";
import { CODEX_TOKEN_SOURCE } from "@repo/core/modules/codex/adapters/token-source/codex-token-source.port";

const TIER_OF_SPEED: Readonly<Record<string, string | null>> = {
  standard: null,
  fast: "priority",
};

const AT = "2026-12-24T09:00:01.000Z";

export const CODEX_THREAD = "019b4f8e-0000-7000-8000-000000000001";

interface RolloutPlaceInput {
  thread?: string;
  day?: string;
}

export function codexTokenSource(
  env: Record<string, string>,
): CodexTokenSourceAdapter {
  return new CodexTokenSourceAdapter({
    whenUsable: () => Promise.resolve(),
    agentEnvironment: (extra) => ({ ...env, ...extra }),
  });
}

export function readsCodexFrom(source: AgentTokenSource): {
  provide: symbol;
  useValue: AgentTokenSource;
} {
  return { provide: CODEX_TOKEN_SOURCE, useValue: source };
}

export function codexRolloutIn(
  codexHome: string,
  { thread = CODEX_THREAD, day = "2026-12-24" }: RolloutPlaceInput = {},
): string {
  return join(
    codexHome,
    "sessions",
    ...day.split("-"),
    `rollout-${day}T09-00-01-${thread}.jsonl`,
  );
}

export async function writeRollout(
  file: string,
  lines: readonly string[],
): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, lines.join(""));
}

export function codexLine(
  type: string,
  { at = AT, ...payload }: { at?: string; [key: string]: unknown },
): string {
  return `${JSON.stringify({ timestamp: at, type, payload })}\n`;
}

export function codexMetaLine(given: Record<string, unknown> = {}): string {
  return codexLine("session_meta", {
    id: CODEX_THREAD,
    session_id: CODEX_THREAD,
    timestamp: AT,
    cwd: "/code/platform",
    originator: "codex_exec",
    cli_version: "0.180.0",
    source: "exec",
    ...given,
  });
}

export function codexInstructionLine(sessionId: string, speed = ""): string {
  return codexLine("response_item", {
    type: "message",
    role: "developer",
    content: [
      {
        type: "input_text",
        text: `Work in this worktree.\n\n${speed}\n\nVerdikt session: ${sessionId}\n\nMore.`,
      },
    ],
  });
}

export function codexSettingsLine(
  settings: Record<string, unknown>,
  threadId: string | null = CODEX_THREAD,
): string {
  return codexLine("event_msg", {
    type: "thread_settings_applied",
    ...(threadId === null ? {} : { thread_id: threadId }),
    thread_settings: { model: "gpt-6.2-sol", ...settings },
  });
}

export function codexRecordLine(
  id: string,
  {
    at = AT,
    usage = {},
    ...given
  }: {
    at?: string;
    usage?: Record<string, number>;
    [key: string]: unknown;
  } = {},
): string {
  return codexLine("token_usage_record", {
    at,
    thread_id: CODEX_THREAD,
    turn_id: "turn",
    session_id: CODEX_THREAD,
    root_turn_id: "turn",
    response_id: id,
    model: "gpt-6.2-sol",
    usage: {
      input_tokens: 12_000,
      cached_input_tokens: 4000,
      cache_write_input_tokens: 7000,
      output_tokens: 300,
      reasoning_output_tokens: 200,
      total_tokens: 12_300,
      ...usage,
    },
    turn_token_usage: { input_tokens: 90_000, output_tokens: 9000 },
    thread_token_usage: { input_tokens: 900_000, output_tokens: 90_000 },
    ...given,
  });
}

export function codexReplyLines(reply: ReplyTokens): string[] {
  const { tokens, webSearches } = reply;
  return [
    codexSettingsLine({ service_tier: TIER_OF_SPEED[reply.speed] }),
    ...Array.from({ length: webSearches }, () =>
      codexLine("response_item", {
        type: "web_search_call",
        action: { type: "search", query: "zstd" },
      }),
    ),
    codexRecordLine(reply.id.replace("codex:", ""), {
      at: reply.at.toISOString(),
      model: reply.model,
      usage: {
        input_tokens: reply.promptTokens,
        cached_input_tokens: tokens.cacheRead,
        cache_write_input_tokens: tokens.cacheWriteShort,
        output_tokens: tokens.output,
      },
    }),
  ];
}
