import { createHash } from "node:crypto";
import { isAbsolute } from "node:path";

import type {
  HookFacts,
  SkillCallFacts,
} from "@repo/core/modules/session/domain/session/session.types";
import { z } from "zod";

const WRITING_TOOLS: readonly string[] = ["Write", "Edit", "MultiEdit"];

const SKILL_TOOL = "Skill";

const text = z.string().nullable().catch(null);

const hookBodySchema = z.object({
  session_id: z.uuid().nullable().catch(null),
  transcript_path: text,
  tool_use_id: text,
  tool_name: text,
  tool_input: z.unknown().optional(),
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

const NO_FACTS: HookFacts = {
  conversationId: null,
  conversationFile: null,
  toolUseId: null,
  toolName: null,
  toolInputDigest: null,
  agentId: null,
  notificationType: null,
  interrupted: false,
  writtenFile: null,
  lastAssistantMessage: null,
  promptId: null,
  skillCall: null,
  switchedModel: null,
  effortLevel: null,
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
    notificationType: data.notification_type,
    interrupted: data.is_interrupt,
    writtenFile: writtenFileOf(data.tool_name, data.tool_input),
    lastAssistantMessage: data.last_assistant_message,
    promptId: data.prompt_id,
    skillCall: skillCallOf(data),
    switchedModel: data.requested_model ?? data.to_model,
    effortLevel: data.effort?.level ?? null,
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
