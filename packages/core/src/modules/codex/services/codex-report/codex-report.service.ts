import { createHash } from "node:crypto";
import { basename } from "node:path";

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
import { conversationFileNamed } from "@repo/core/modules/codex/domain/codex-agent/codex-conversation.catalog";
import {
  CODEX_HOOK_EVENTS,
  CODEX_PERMISSION_REQUEST,
  CODEX_QUESTION_TOOL,
} from "@repo/core/modules/codex/domain/codex-agent/codex-hook.catalog";
import { z } from "zod";

const text = z.string().nullable().catch(null);

const TOLD_OF_THE_MAIN_AGENT: ReadonlySet<AgentEvent> = new Set([
  "session-started",
  "prompt-submitted",
  "reply-ended",
  "reply-interrupted",
  "session-ended",
]);

const hookBodySchema = z.object({
  session_id: z.uuid().nullable().catch(null),
  transcript_path: text,
  tool_use_id: text,
  tool_name: text,
  tool_input: z.unknown().optional(),
  agent_id: text,
  turn_id: text,
  model: text,
  last_assistant_message: text,
  prompt: text,
});

type HookBody = z.infer<typeof hookBodySchema>;

const EMPTY_BODY: HookBody = {
  session_id: null,
  transcript_path: null,
  tool_use_id: null,
  tool_name: null,
  agent_id: null,
  turn_id: null,
  model: null,
  last_assistant_message: null,
  prompt: null,
};

const TYPED_SKILL = /(?<![\w$])\$([\p{L}\p{N}_]+(?:[:-][\p{L}\p{N}_]+)*)/gu;

const commandSchema = z.object({
  command: z.union([z.string(), z.array(z.string())]),
});

const questionsSchema = z.object({
  questions: z.array(z.object({ question: z.string() })),
});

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
  public namesOf(event: AgentEvent): readonly string[] {
    return eventNamesIn(CODEX_HOOK_EVENTS, event);
  }

  public read(event: string, body: unknown): AgentReport {
    const read = hookBodySchema.safeParse(body);
    const data = read.success ? read.data : EMPTY_BODY;
    const told = CODEX_HOOK_EVENTS.get(event) ?? null;
    const isSubagent = data.agent_id !== null;
    const asksUser =
      told === "tool-started" && data.tool_name === CODEX_QUESTION_TOOL;
    return {
      event:
        told !== null && isSubagent && TOLD_OF_THE_MAIN_AGENT.has(told)
          ? null
          : told,
      facts: {
        ...NO_HOOK_FACTS,
        conversationId: data.session_id,
        conversationFile: isSubagent ? null : this.fileOf(data),
        toolUseId: data.tool_use_id,
        toolName: data.tool_name,
        toolInputDigest: digestOf(data.tool_input),
        agentId: data.agent_id,
        asksUser,
        promptId: isSubagent ? null : data.turn_id,
        switchedModel: isSubagent ? null : data.model,
        lastAssistantMessage: data.last_assistant_message,
        typedSkills: data.agent_id === null ? this.typedIn(data.prompt) : [],
      },
      ask: asksUser
        ? this.questionOf(data)
        : event === CODEX_PERMISSION_REQUEST
          ? this.askOf(data)
          : null,
      stop: { lastMessage: data.last_assistant_message, waitsOnWork: false },
    };
  }

  private fileOf({
    session_id: conversationId,
    transcript_path: file,
  }: HookBody): string | null {
    return conversationId !== null &&
      file !== null &&
      conversationFileNamed(basename(file), conversationId)
      ? file
      : null;
  }

  private questionOf({ tool_input: input }: HookBody): AgentAsk {
    const read = questionsSchema.safeParse(input);
    const questions = read.success ? read.data.questions : [];
    return {
      ask: "answer",
      request: questions.map(({ question }) => oneLine(question)).join(" "),
    };
  }

  private typedIn(prompt: string | null): string[] {
    return [
      ...new Set(
        [...(prompt ?? "").matchAll(TYPED_SKILL)].map(([, name]) => name ?? ""),
      ),
    ];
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
