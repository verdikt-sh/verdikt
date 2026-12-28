import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";

import { Injectable } from "@nestjs/common";
import type {
  AgentAsk,
  AgentEvent,
  AgentReport,
  AgentStatus,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  eventNamesIn,
  NO_HOOK_FACTS,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  GROK_ASKS,
  GROK_HOOK_EVENTS,
  GROK_NOTIFICATION,
  GROK_SUBAGENT_EVENTS,
} from "@repo/core/modules/grok/domain/grok-agent/grok-hook.catalog";
import { z } from "zod";

const WRITING_TOOLS: ReadonlySet<string> = new Set([
  "search_replace",
  "write",
  "write_file",
]);

const LEAVING = "shutdown";

const IDLE = "idle_prompt";

const RUNNING_TASK = "running";

const text = z.string().nullable().catch(null);

const hookBodySchema = z.object({
  session_id: z.uuid().nullable().catch(null),
  transcript_path: text,
  tool_use_id: text,
  tool_name: text,
  tool_input: z.unknown().optional(),
  agent_id: text,
  agent_type: text,
  notification_type: text,
  message: text,
  reason: text,
  is_interrupt: z.boolean().catch(false),
  last_assistant_message: text,
  prompt: text,
  backgroundTasks: z
    .array(z.object({ status: z.string().catch("") }))
    .catch([]),
});

type HookBody = z.infer<typeof hookBodySchema>;

const EMPTY_BODY: HookBody = {
  session_id: null,
  transcript_path: null,
  tool_use_id: null,
  tool_name: null,
  agent_id: null,
  agent_type: null,
  notification_type: null,
  message: null,
  reason: null,
  is_interrupt: false,
  last_assistant_message: null,
  prompt: null,
  backgroundTasks: [],
};

const TYPED_SKILL = /^\s*\/([^\s/]+)(?=\s|$)/u;

const writtenFileSchema = z.object({ file_path: z.string() });

function digestOf(input: unknown): string | null {
  return input === undefined
    ? null
    : createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

function writtenFileOf({
  tool_name: tool,
  tool_input: input,
}: HookBody): string | null {
  const read = writtenFileSchema.safeParse(input);
  return tool !== null &&
    WRITING_TOOLS.has(tool) &&
    read.success &&
    isAbsolute(read.data.file_path)
    ? read.data.file_path
    : null;
}

@Injectable()
export class GrokReportService implements AgentStatus {
  public namesOf(event: AgentEvent): readonly string[] {
    return eventNamesIn(GROK_HOOK_EVENTS, event);
  }

  public read(event: string, body: unknown): AgentReport {
    const read = hookBodySchema.safeParse(body);
    const data = read.success ? read.data : EMPTY_BODY;
    const isSubagent = data.agent_type !== null;
    const ask = event === GROK_NOTIFICATION ? this.askOf(data) : null;
    return {
      event: this.eventOf(event, { data, ask, isSubagent }),
      facts: {
        ...NO_HOOK_FACTS,
        conversationId: isSubagent ? null : data.session_id,
        conversationFile: isSubagent ? null : data.transcript_path,
        toolUseId: data.tool_use_id,
        toolName: data.tool_name,
        toolInputDigest: digestOf(data.tool_input),
        agentId: isSubagent ? data.session_id : data.agent_id,
        asksUser: ask !== null,
        waitsForUser: data.notification_type === IDLE,
        interrupted: data.is_interrupt,
        writtenFile: writtenFileOf(data),
        lastAssistantMessage: data.last_assistant_message,
        typedSkills: isSubagent ? [] : this.typedIn(data.prompt),
      },
      ask,
      stop: {
        lastMessage: data.last_assistant_message,
        waitsOnWork: data.backgroundTasks.some(
          ({ status }) => status === RUNNING_TASK,
        ),
      },
    };
  }

  private eventOf(
    name: string,
    {
      data,
      ask,
      isSubagent,
    }: { data: HookBody; ask: AgentAsk | null; isSubagent: boolean },
  ): AgentEvent | null {
    const told = GROK_HOOK_EVENTS.get(name) ?? null;
    if (told === "reply-ended" && data.reason === LEAVING) {
      return null;
    }
    const event = ask === null ? told : this.askedEventOf(ask);
    return isSubagent && event !== null && !GROK_SUBAGENT_EVENTS.has(event)
      ? null
      : event;
  }

  private typedIn(prompt: string | null): string[] {
    const name = TYPED_SKILL.exec(prompt ?? "")?.[1] ?? null;
    return name === null ? [] : [name];
  }

  private askedEventOf({ ask }: AgentAsk): AgentEvent {
    return ask === "permission" ? "permission-asked" : "answer-asked";
  }

  private askOf({
    notification_type: type,
    message,
  }: HookBody): AgentAsk | null {
    const ask = GROK_ASKS.get(type ?? "") ?? null;
    return ask === null ? null : { ask, request: message ?? "" };
  }
}
