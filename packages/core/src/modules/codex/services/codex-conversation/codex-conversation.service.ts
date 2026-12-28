import { join } from "node:path";

import { Injectable } from "@nestjs/common";
import type {
  AgentConversation,
  ConversationMessage,
  MessageUsage,
  TranscriptMessage,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { CodexHomeService } from "@repo/core/modules/codex/services/codex-home/codex-home.service";
import { z } from "zod";

const SESSIONS_FOLDER = "sessions";
const DATED_FOLDERS = 3;
const ROLLOUT = "rollout-";
const CONVERSATION_EXTENSION = ".jsonl";

const GIVEN_BY_CODEX: readonly string[] = ["<", "# AGENTS.md instructions"];

const messageLineSchema = z.object({
  type: z.literal("response_item"),
  payload: z.object({
    type: z.literal("message"),
    role: z.enum(["user", "assistant"]),
    content: z.array(
      z.object({ type: z.string(), text: z.string().optional() }),
    ),
  }),
});

const USAGE_MARK = '"token_usage_record"';

const usageLineSchema = z.object({
  type: z.literal("token_usage_record"),
  payload: z.object({
    response_id: z.string().min(1),
    usage: z.object({
      input_tokens: z.number(),
      cached_input_tokens: z.number(),
      cache_write_input_tokens: z.number().default(0),
      output_tokens: z.number(),
    }),
  }),
});

interface MessageLine {
  from: "user" | "assistant";
  texts: string[];
}

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function messageIn(line: string): MessageLine | null {
  const read = messageLineSchema.safeParse(parsed(line));
  if (!read.success) {
    return null;
  }
  const { role, content } = read.data.payload;
  const texts = content
    .flatMap(({ text }) => (text === undefined ? [] : [text.trim()]))
    .filter(
      (text) =>
        text !== "" &&
        !(
          role === "user" &&
          GIVEN_BY_CODEX.some((start) => text.startsWith(start))
        ),
    );
  return { from: role, texts };
}

function turnIn(line: string): TranscriptMessage | null {
  const message = messageIn(line);
  if (message === null) {
    return null;
  }
  if (message.from === "assistant") {
    return { from: "assistant", text: message.texts.at(-1) ?? null };
  }
  return message.texts.length === 0 ? null : { from: "user" };
}

function saidIn(line: string): ConversationMessage | null {
  const message = messageIn(line);
  return message === null || message.texts.length === 0
    ? null
    : { from: message.from, text: message.texts.join("\n\n") };
}

function usageIn(line: string): MessageUsage | null {
  if (!line.includes(USAGE_MARK)) {
    return null;
  }
  const read = usageLineSchema.safeParse(parsed(line));
  if (!read.success) {
    return null;
  }
  const { response_id: messageId, usage } = read.data.payload;
  const reused = usage.cached_input_tokens + usage.cache_write_input_tokens;
  return {
    messageId,
    tokens: Math.max(0, usage.input_tokens - reused) + usage.output_tokens,
  };
}

@Injectable()
export class CodexConversationService implements AgentConversation {
  public readonly namedBy = "agent";

  public readonly turnIn = turnIn;

  public readonly saidIn = saidIn;

  public readonly usageIn = usageIn;

  public constructor(private readonly home: CodexHomeService) {}

  public folder(): string {
    return join(this.home.path(), SESSIONS_FOLDER);
  }

  public isNamed(inside: readonly string[], conversationId: string): boolean {
    const name = inside.at(-1) ?? "";
    return (
      inside.length === DATED_FOLDERS + 1 &&
      name.startsWith(ROLLOUT) &&
      name.endsWith(`-${conversationId}${CONVERSATION_EXTENSION}`)
    );
  }
}
