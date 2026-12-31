export type AgentEffort =
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max"
  | "ultra"
  | "persistent";

export type AgentPermissionMode =
  | "own"
  | "ask"
  | "accept-edits"
  | "auto"
  | "full-access";

export type AgentStepCapability = "mcp" | "resume" | "workflow" | "usage";

export interface AgentPermissionModeOption {
  mode: AgentPermissionMode;
  label: string;
  description: string;
}

export type AgentStepRun = "session" | "unattended";

export interface AgentStepTraits {
  runs: AgentStepRun;
  capabilities: readonly AgentStepCapability[];
  runsCommandUnder: AgentPermissionMode | null;
}

export interface AgentDescription {
  id: string;
  label: string;
  shortLabel: string;
  icon: string;
  command: string;
  installCommand: string;
  permissionModes: readonly AgentPermissionModeOption[];
  newLineKeys: string | null;
  accounts: boolean;
  environmentPrefix: string;
  fastModeCost: string | null;
  skillsFolder: string | null;
  projectSettings: readonly string[];
  modelPrefixes: readonly string[];
  modelNameOf: (model: string) => string | null;
  step: AgentStepTraits;
}

export interface SkillCallFacts {
  expansionType: string | null;
  commandName: string | null;
  commandSource: string | null;
  toolSkill: string | null;
}

export type AgentEvent =
  | "session-started"
  | "prompt-expanded"
  | "prompt-submitted"
  | "tool-started"
  | "permission-asked"
  | "answer-asked"
  | "tool-ended"
  | "tool-failed"
  | "notified"
  | "subagent-ended"
  | "model-switched"
  | "reply-ended"
  | "reply-failed"
  | "reply-interrupted"
  | "session-ended";

export interface HookFacts {
  permissionMode: AgentPermissionMode | null;
  conversationId: string | null;
  conversationFile: string | null;
  conversationCleared: boolean;
  toolUseId: string | null;
  toolName: string | null;
  toolInputDigest: string | null;
  agentId: string | null;
  asksUser: boolean;
  waitsForUser: boolean;
  interrupted: boolean;
  writtenFile: string | null;
  lastAssistantMessage: string | null;
  promptId: string | null;
  skillCall: SkillCallFacts | null;
  typedSkills: readonly string[];
  switchedModel: string | null;
  effortLevel: string | null;
  workflowRunId: string | null;
  workflowScriptPath: string | null;
  workflowRunning: boolean;
}

export interface AgentAsk {
  ask: "permission" | "answer";
  request: string;
}

export interface AgentStop {
  lastMessage: string | null;
  waitsOnWork: boolean;
}

export type TranscriptMessage =
  | { from: "user" }
  | { from: "assistant"; text: string | null };

export interface ConversationMessage {
  from: "user" | "assistant";
  text: string;
}

export interface UnhookedReport {
  event: "reply-failed" | "tool-failed";
  promptId: string | null;
  toolUseId: string | null;
}

export interface MessageUsage {
  messageId: string;
  tokens: number;
}

export type AgentStartConversation =
  | { kind: "new"; id: string }
  | { kind: "resume"; id: string | null }
  | { kind: "fork"; from: string; id: string };

export interface AgentHooks {
  url: string;
  tokenVariable: string;
  commandVariable: string | null;
}

export interface AgentMailboxCommand {
  folder: string;
  env: Readonly<Record<string, string>>;
}

export type AgentCommandDoor = "loopback" | "mailbox";

export interface AgentStart {
  conversation: AgentStartConversation;
  prompt: string | null;
  model: string;
  permissionMode: AgentPermissionMode;
  instruction: string;
  isStep: boolean;
  hasCommand: boolean;
  accountEnv: Readonly<Record<string, string>>;
  lockedFolder: string | null;
  hooks: AgentHooks | null;
  requestsFolder: string | null;
  mailboxCommand: AgentMailboxCommand | null;
  pluginFolders: readonly string[];
  mcpConfig: string | null;
  workflowScript: string | null;
  skillsFolder: string | null;
}

export interface AgentUnattendedRun {
  runId: string;
  conversation: AgentStartConversation;
  accountEnv: Readonly<Record<string, string>>;
  prompt: string;
  model: string;
  effort: AgentEffort;
  permissionMode: AgentPermissionMode;
  instruction: string;
  lockedFolder: string | null;
  requestsFolder: string | null;
  hooks: AgentHooks | null;
  mcpConfig: string | null;
  skillFile: string | null;
  outputs: readonly string[];
}

export interface ClosingMessage {
  reply: string;
  outputs: Record<string, string | null>;
}

export type ClosingMessageReading =
  | { message: ClosingMessage; problem: null }
  | { message: null; problem: string };
