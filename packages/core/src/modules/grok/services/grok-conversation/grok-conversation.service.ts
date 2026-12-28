import { join } from "node:path";

import { Injectable } from "@nestjs/common";
import type {
  AgentConversation,
  CarriedConversation,
  ConversationMessage,
  TranscriptMessage,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  carriedConversationTo,
  GROK_PROJECTS_FOLDER,
  insideProjectOf,
} from "@repo/core/modules/grok/domain/grok-agent/grok-conversation.catalog";
import { GrokHomeService } from "@repo/core/modules/grok/services/grok-home/grok-home.service";
import { z } from "zod";

const ASKED = /<user_query>\n?(?<asked>[\s\S]*?)\n?<\/user_query>/u;

const GIVEN_BY_GROK = "<";

const messageLineSchema = z.object({
  role: z.enum(["user", "assistant"]),
  message: z.object({
    content: z.array(
      z.object({ type: z.string(), text: z.string().optional() }),
    ),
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

function askedIn(text: string): string {
  const asked = ASKED.exec(text)?.groups?.asked;
  if (asked !== undefined) {
    return asked.trim();
  }
  return text.startsWith(GIVEN_BY_GROK) ? "" : text;
}

function messageIn(line: string): MessageLine | null {
  const read = messageLineSchema.safeParse(parsed(line));
  if (!read.success) {
    return null;
  }
  const { role, message } = read.data;
  const texts = message.content
    .flatMap(({ text }) => (text === undefined ? [] : [text.trim()]))
    .map((text) => (role === "user" ? askedIn(text) : text))
    .filter((text) => text !== "");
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

@Injectable()
export class GrokConversationService implements AgentConversation {
  public readonly namedBy = "verdikt";

  public readonly unhookedIn = null;

  public readonly turnIn = turnIn;

  public readonly saidIn = saidIn;

  public constructor(private readonly home: GrokHomeService) {}

  public folder(): string {
    return join(this.home.path(), GROK_PROJECTS_FOLDER);
  }

  public usageIn(): null {
    return null;
  }

  public carriedTo(folder: string, file: string): CarriedConversation | null {
    return carriedConversationTo(folder, file);
  }

  public isNamed(inside: readonly string[], conversationId: string): boolean {
    const [, ...rest] = inside;
    return rest.join("/") === insideProjectOf(conversationId).join("/");
  }

  public lastReplyIn(lines: readonly string[]): string | null {
    return (
      lines.map(saidIn).findLast((said) => said?.from === "assistant")?.text ??
      null
    );
  }
}
