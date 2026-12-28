import type {
  AgentDescription,
  AgentEffort,
  AgentEvent,
  HookFacts,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { CLAUDE_AGENT } from "@repo/core/modules/claude-code/domain/claude-agent/claude-agent.catalog";
import { CODEX_AGENT } from "@repo/core/modules/codex/domain/codex-agent/codex-agent.catalog";
import { GROK_AGENT } from "@repo/core/modules/grok/domain/grok-agent/grok-agent.catalog";

const DESCRIBED = [CLAUDE_AGENT, CODEX_AGENT, GROK_AGENT] as const;

export type ListedAgent = (typeof DESCRIBED)[number]["id"];

export type ListedAgentWithAccounts = Extract<
  (typeof DESCRIBED)[number],
  { accounts: true }
>["id"];

export type AgentName = string;

export const AGENT_DESCRIPTIONS: readonly AgentDescription[] = DESCRIBED;

export const AGENT_NAMES: readonly AgentName[] = DESCRIBED.map(({ id }) => id);

const TASK_DESCRIPTION = CLAUDE_AGENT;

export const TASK_AGENT: AgentName = TASK_DESCRIPTION.id;

export const PROJECT_SKILLS_FOLDER: string = TASK_DESCRIPTION.skillsFolder;

export const AGENT_BEFORE_NAMES: AgentName = "claude";

export const AGENT_DEFAULT_MODEL = "default";

export const TOKEN_SOURCE_LINES_AT_ONCE = 200;

export const AGENT_COMMAND_VARIABLE = "VERDIKT_COMMAND";

export const AGENT_EFFORTS: readonly AgentEffort[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

export const NO_HOOK_FACTS: HookFacts = {
  permissionMode: null,
  conversationId: null,
  conversationFile: null,
  conversationCleared: false,
  toolUseId: null,
  toolName: null,
  toolInputDigest: null,
  agentId: null,
  asksUser: false,
  waitsForUser: false,
  interrupted: false,
  writtenFile: null,
  lastAssistantMessage: null,
  promptId: null,
  skillCall: null,
  typedSkills: [],
  switchedModel: null,
  effortLevel: null,
  workflowRunId: null,
  workflowScriptPath: null,
  workflowRunning: false,
};

export function eventNamesIn(
  events: ReadonlyMap<string, AgentEvent>,
  event: AgentEvent,
): string[] {
  return [...events].flatMap(([name, told]) => (told === event ? [name] : []));
}

export function startsByDefault(id: AgentName): boolean {
  return id === TASK_AGENT;
}

export function isAgentName(value: string | null): boolean {
  return AGENT_NAMES.some((name) => name === value);
}

export function agentDescriptionOf(id: string): AgentDescription | null {
  return AGENT_DESCRIPTIONS.find((agent) => agent.id === id) ?? null;
}
