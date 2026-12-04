import { Injectable } from "@nestjs/common";
import type { SessionAsk } from "@repo/core/modules/session/domain/session/session.types";
import { z } from "zod";

const QUESTION_TOOL = "AskUserQuestion";

const PERMISSION_NOTIFICATIONS: ReadonlySet<string> = new Set([
  "permission_prompt",
]);

const ANSWER_NOTIFICATIONS: ReadonlySet<string> = new Set([
  "elicitation_dialog",
  "elicitation_url_dialog",
  "agent_needs_input",
]);

const text = z.string().nullable().catch(null);

const askBodySchema = z.object({
  tool_name: text,
  tool_input: z.unknown().optional(),
  message: text,
  notification_type: text,
});

const questionsSchema = z.object({
  questions: z.array(z.object({ question: z.string() })).min(1),
});

const commandSchema = z.object({ command: z.string() });
const fileSchema = z.object({ file_path: z.string() });
const urlSchema = z.object({ url: z.string() });

const stopBodySchema = z.object({
  last_assistant_message: text,
  background_tasks: z
    .array(z.object({ status: z.string().catch("") }))
    .catch([]),
});

const EMPTY_BODY = {
  tool_name: null,
  tool_input: undefined,
  message: null,
  notification_type: null,
};

export interface SessionStop {
  lastMessage: string | null;
  waitsOnWork: boolean;
}

function oneLine(value: string): string {
  return value.replaceAll(/\s+/gu, " ").trim();
}

@Injectable()
export class SessionAskDomainService {
  public askOf(event: string, body: unknown): SessionAsk | null {
    const read = askBodySchema.safeParse(body);
    const data = read.success ? read.data : EMPTY_BODY;
    switch (event) {
      case "PermissionRequest":
        return {
          ask: "permission",
          request: this.toolRequest(data.tool_name, data.tool_input),
        };
      case "PreToolUse":
        return data.tool_name === QUESTION_TOOL
          ? { ask: "answer", request: this.question(data.tool_input) }
          : null;
      case "Elicitation":
        return { ask: "answer", request: oneLine(data.message ?? "") };
      case "Notification":
        return this.notified(data.notification_type, data.message);
      default:
        return null;
    }
  }

  public stopOf(body: unknown): SessionStop {
    const read = stopBodySchema.safeParse(body);
    if (!read.success) {
      return { lastMessage: null, waitsOnWork: false };
    }
    return {
      lastMessage: read.data.last_assistant_message,
      waitsOnWork: read.data.background_tasks.some(
        (task) => task.status === "running",
      ),
    };
  }

  private notified(
    type: string | null,
    message: string | null,
  ): SessionAsk | null {
    if (type === null) {
      return null;
    }
    const request = oneLine(message ?? "");
    if (PERMISSION_NOTIFICATIONS.has(type)) {
      return { ask: "permission", request };
    }
    return ANSWER_NOTIFICATIONS.has(type) ? { ask: "answer", request } : null;
  }

  private question(input: unknown): string {
    const read = questionsSchema.safeParse(input);
    return read.success ? oneLine(read.data.questions[0]?.question ?? "") : "";
  }

  private toolRequest(name: string | null, input: unknown): string {
    if (name === null) {
      return "";
    }
    const detail = this.toolDetail(input);
    return detail === "" ? name : `${name}: ${detail}`;
  }

  private toolDetail(input: unknown): string {
    if (input === undefined || input === null) {
      return "";
    }
    const command = commandSchema.safeParse(input);
    if (command.success) {
      return oneLine(command.data.command);
    }
    const file = fileSchema.safeParse(input);
    if (file.success) {
      return file.data.file_path;
    }
    const url = urlSchema.safeParse(input);
    if (url.success) {
      return url.data.url;
    }
    return oneLine(JSON.stringify(input));
  }
}
