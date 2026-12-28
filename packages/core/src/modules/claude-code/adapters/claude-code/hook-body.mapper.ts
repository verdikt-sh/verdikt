import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";

import type {
  AgentNotice,
  HookFacts,
  SkillCallFacts,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { z } from "zod";

const WRITING_TOOLS: readonly string[] = ["Write", "Edit", "MultiEdit"];

const NOTICES: ReadonlyMap<string, AgentNotice> = new Map([
  ["permission_prompt", "asks"],
  ["elicitation_dialog", "asks"],
  ["elicitation_url_dialog", "asks"],
  ["agent_needs_input", "asks"],
  ["idle_prompt", "waits"],
]);

const QUESTION_TOOL = "AskUserQuestion";

const SKILL_TOOL = "Skill";

const WORKFLOW_TOOL = "Workflow";

const WORKFLOW_TASK = /workflow/iu;

const RUNNING_TASK = "running";

const text = z.string().nullable().catch(null);

const hookBodySchema = z.object({
  session_id: z.uuid().nullable().catch(null),
  transcript_path: text,
  tool_use_id: text,
  tool_name: text,
  tool_input: z.unknown().optional(),
  tool_response: z.unknown().optional(),
  background_tasks: z.unknown().optional(),
  agent_id: text,
  notification_type: text,
  is_interrupt: z.boolean().catch(false),
  last_assistant_message: text,
  prompt_id: text,
  effort: z.object({ level: text }).nullable().catch(null),
  expansion_type: text,
  command_name: text,
  command_source: text,
  to_model: text,
  requested_model: text,
});

const writtenFileSchema = z.object({ file_path: z.string() });

const skillInputSchema = z.object({ skill: z.string() });

const workflowResponseSchema = z.object({ runId: z.string().min(1) });

const workflowInputSchema = z.object({ scriptPath: z.string().min(1) });

const backgroundTasksSchema = z
  .array(
    z
      .object({
        type: z.string().catch(""),
        status: z.string().catch(""),
      })
      .nullable()
      .catch(null),
  )
  .catch([]);

const NO_FACTS: HookFacts = {
  conversationId: null,
  conversationFile: null,
  toolUseId: null,
  toolName: null,
  toolInputDigest: null,
  agentId: null,
  asksUser: false,
  notice: null,
  interrupted: false,
  writtenFile: null,
  lastAssistantMessage: null,
  promptId: null,
  skillCall: null,
  switchedModel: null,
  effortLevel: null,
  workflowRunId: null,
  workflowScriptPath: null,
  workflowRunning: false,
};

export function hookFactsOf(body: unknown): HookFacts {
  const read = hookBodySchema.safeParse(body);
  if (!read.success) {
    return NO_FACTS;
  }
  const { data } = read;
  return {
    conversationId: data.session_id,
    conversationFile: data.transcript_path,
    toolUseId: data.tool_use_id,
    toolName: data.tool_name,
    toolInputDigest:
      data.tool_input === undefined
        ? null
        : createHash("sha256")
            .update(JSON.stringify(data.tool_input))
            .digest("hex"),
    agentId: data.agent_id,
    asksUser: data.tool_name === QUESTION_TOOL,
    notice: noticeOf(data.notification_type),
    interrupted: data.is_interrupt,
    writtenFile: writtenFileOf(data.tool_name, data.tool_input),
    lastAssistantMessage: data.last_assistant_message,
    promptId: data.prompt_id,
    skillCall: skillCallOf(data),
    switchedModel: data.requested_model ?? data.to_model,
    effortLevel: data.effort?.level ?? null,
    ...workflowFactsOf(data),
  };
}

function noticeOf(notification: string | null): AgentNotice | null {
  return notification === null ? null : (NOTICES.get(notification) ?? null);
}

function workflowFactsOf(
  data: z.infer<typeof hookBodySchema>,
): Pick<HookFacts, "workflowRunId" | "workflowScriptPath" | "workflowRunning"> {
  const called = data.tool_name === WORKFLOW_TOOL;
  const response = workflowResponseSchema.safeParse(data.tool_response);
  const input = workflowInputSchema.safeParse(data.tool_input);
  return {
    workflowRunId: called && response.success ? response.data.runId : null,
    workflowScriptPath: called && input.success ? input.data.scriptPath : null,
    workflowRunning: backgroundTasksSchema
      .parse(data.background_tasks ?? [])
      .some(
        (task) =>
          task !== null &&
          WORKFLOW_TASK.test(task.type) &&
          task.status === RUNNING_TASK,
      ),
  };
}

function writtenFileOf(
  toolName: string | null,
  toolInput: unknown,
): string | null {
  if (toolName === null || !WRITING_TOOLS.includes(toolName)) {
    return null;
  }
  const input = writtenFileSchema.safeParse(toolInput);
  return input.success && isAbsolute(input.data.file_path)
    ? input.data.file_path
    : null;
}

function toolSkillOf(
  toolName: string | null,
  toolInput: unknown,
): string | null {
  if (toolName !== SKILL_TOOL) {
    return null;
  }
  const input = skillInputSchema.safeParse(toolInput);
  return input.success ? input.data.skill : null;
}

function skillCallOf(
  data: z.infer<typeof hookBodySchema>,
): SkillCallFacts | null {
  const skillCall = {
    expansionType: data.expansion_type,
    commandName: data.command_name,
    commandSource: data.command_source,
    toolSkill: toolSkillOf(data.tool_name, data.tool_input),
  };
  return Object.values(skillCall).every((value) => value === null)
    ? null
    : skillCall;
}
