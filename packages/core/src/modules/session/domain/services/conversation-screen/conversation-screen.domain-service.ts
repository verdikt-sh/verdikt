import { stripVTControlCharacters } from "node:util";

import { Injectable } from "@nestjs/common";
import type { ConversationMessage } from "@repo/core/modules/agent-provider/domain/agent/agent.types";

const MAX_MESSAGES = 40;
const ROW_BREAK = "\r\n";
const MARKS = { user: "\u001B[1m❯ ", assistant: "⏺ " } as const;
const END = "\u001B[0m";
const INDENT = "  ";
const CONTROL = /[^\P{Cc}\t\n]/gu;

@Injectable()
export class ConversationScreenDomainService {
  public of(messages: readonly ConversationMessage[]): string | null {
    return messages.length === 0
      ? null
      : messages
          .slice(-MAX_MESSAGES)
          .map((message) => this.shown(message))
          .join(`${ROW_BREAK}${ROW_BREAK}`);
  }

  private shown({ from, text }: ConversationMessage): string {
    const rows = stripVTControlCharacters(text)
      .replaceAll(CONTROL, "")
      .split("\n")
      .join(`${ROW_BREAK}${INDENT}`);
    return `${MARKS[from]}${rows}${END}`;
  }
}
