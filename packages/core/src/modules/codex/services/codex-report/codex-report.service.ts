import { createHash } from "node:crypto";

import { Injectable } from "@nestjs/common";
import type {
  AgentAsk,
  AgentEvent,
  AgentReport,
  AgentStatus,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { NO_HOOK_FACTS } from "@repo/core/modules/agent-provider/agent-provider.service";
import { z } from "zod";

const text = z.string().nullable().catch(null);

const hookBodySchema = z.object({
  session_id: z.uuid().nullable().catch(null),
  transcript_path: text,
  tool_use_id: text,
  tool_name: text,
  tool_input: z.unknown().optional(),
  agent_id: text,
  last_assistant_message: text,
});

type HookBody = z.infer<typeof hookBodySchema>;

const EMPTY_BODY: HookBody = {
  session_id: null,
  transcript_path: null,
  tool_use_id: null,
  tool_name: null,
  agent_id: null,
  last_assistant_message: null,
};

const commandSchema = z.object({
  command: z.union([z.string(), z.array(z.string())]),
});

const PERMISSION_REQUEST = "PermissionRequest";

const EVENTS: ReadonlyMap<string, AgentEvent> = new Map([
  ["SessionStart", "session-started"],
  ["UserPromptSubmit", "prompt-submitted"],
  [PERMISSION_REQUEST, "permission-asked"],
  ["PostToolUse", "tool-ended"],
  ["SubagentStop", "subagent-ended"],
  ["Stop", "reply-ended"],
  ["Interrupt", "reply-interrupted"],
  ["SessionEnd", "session-ended"],
]);

function oneLine(value: string): string {
  return value.replaceAll(/\s+/gu, " ").trim();
}

function digestOf(input: unknown): string | null {
  return input === undefined
    ? null
    : createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

@Injectable()
export class CodexReportService implements AgentStatus {
  public read(event: string, body: unknown): AgentReport {
    const read = hookBodySchema.safeParse(body);
    const data = read.success ? read.data : EMPTY_BODY;
    return {
      event: EVENTS.get(event) ?? null,
      facts: {
        ...NO_HOOK_FACTS,
        conversationId: data.session_id,
        conversationFile: data.transcript_path,
        toolUseId: data.tool_use_id,
        toolName: data.tool_name,
        toolInputDigest: digestOf(data.tool_input),
        agentId: data.agent_id,
        lastAssistantMessage: data.last_assistant_message,
      },
      ask: event === PERMISSION_REQUEST ? this.askOf(data) : null,
      stop: { lastMessage: data.last_assistant_message, waitsOnWork: false },
    };
  }

  private askOf({ tool_name: tool, tool_input: input }: HookBody): AgentAsk {
    const read = commandSchema.safeParse(input);
    const command = read.success
      ? oneLine([read.data.command].flat().join(" "))
      : "";
    const request = [tool ?? "", command].filter((part) => part !== "");
    return { ask: "permission", request: request.join(": ") };
  }
}
