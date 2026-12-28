import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";

export const SESSION_STATUSES = [
  "idle",
  "working",
  "unread",
  "needs-input",
  "failed",
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const BUSY_STATUSES = [
  "working",
  "needs-input",
] as const satisfies readonly SessionStatus[];

export type SessionState = "on" | "off";

export const SESSION_EFFORTS = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

export type SessionEffort = (typeof SESSION_EFFORTS)[number];

export const SESSION_PERMISSION_MODES = [
  "own",
  "ask",
  "accept-edits",
  "auto",
  "full-access",
] as const;

export type SessionPermissionMode = (typeof SESSION_PERMISSION_MODES)[number];

export interface SessionWording {
  id: string;
  taskId: string;
  title: string;
}

export type StepConversation =
  | { kind: "new" }
  | { kind: "reuse" | "fork"; sessionId: string };

export interface StepStart {
  seq: number;
  title: string | null;
  prompt: string;
  model: string;
  effort: SessionEffort;
  instruction: string | null;
  conversation: StepConversation;
  environment: Record<string, string>;
  agent: AgentName;
}

export interface StepSessionInput {
  sessionId: string;
  step: StepStart;
  laneId?: string | null;
}

export const HOOK_EVENTS = [
  "UserPromptSubmit",
  "PreToolUse",
  "PermissionRequest",
  "PostToolUse",
  "PostToolUseFailure",
  "Notification",
  "Elicitation",
  "Stop",
  "StopFailure",
  "SessionEnd",
  "SubagentStop",
] as const;

export type HookEvent = (typeof HOOK_EVENTS)[number];

export const PROMPT_EVENT: HookEvent = "UserPromptSubmit";

export const CONVERSATION_END_EVENT: HookEvent = "SessionEnd";

export const REPLY_END_EVENT: HookEvent = "Stop";

export const REPLY_EVENTS: readonly HookEvent[] = [
  "PreToolUse",
  "PermissionRequest",
  "PostToolUse",
  "PostToolUseFailure",
  "SubagentStop",
  REPLY_END_EVENT,
];

export const HOOK_TOKEN_VARIABLE = "VERDIKT_HOOK_TOKEN";

export const HOOK_URL_VARIABLE = "VERDIKT_HOOK_URL";

export const AGENT_COMMAND_VARIABLE = "VERDIKT_COMMAND";

export const COMMAND_REQUESTS_VARIABLE = "VERDIKT_COMMAND_REQUESTS";

export const COMMAND_ANSWERS_VARIABLE = "VERDIKT_COMMAND_ANSWERS";

export interface HookFacts {
  permissionMode: SessionPermissionMode | null;
  conversationId: string | null;
  conversationFile: string | null;
  toolUseId: string | null;
  toolName: string | null;
  toolInputDigest: string | null;
  agentId: string | null;
  notificationType: string | null;
  interrupted: boolean;
  writtenFile: string | null;
  lastAssistantMessage: string | null;
  promptId: string | null;
  skillCall: SkillCallFacts | null;
  switchedModel: string | null;
  effortLevel: string | null;
  workflowRunId: string | null;
  workflowScriptPath: string | null;
  workflowRunning: boolean;
}

export interface SkillCallFacts {
  expansionType: string | null;
  commandName: string | null;
  commandSource: string | null;
  toolSkill: string | null;
}

export const SKILL_CALLERS = ["person", "flow", "agent"] as const;

export type SkillCaller = (typeof SKILL_CALLERS)[number];

export interface SkillCall {
  skill: string;
  caller: SkillCaller;
}

export const SESSION_ASKS = ["permission", "answer"] as const;

export interface SessionAsk {
  ask: (typeof SESSION_ASKS)[number];
  request: string;
}

export interface SessionExit {
  code: number | null;
  signal: string | null;
  error: string | null;
}

export interface PendingRequest {
  toolUseId: string | null;
  agentId: string | null;
}

export interface ToolInFlight {
  toolUseId: string | null;
  toolName: string | null;
  toolInputDigest: string | null;
  agentId: string | null;
}

export interface MarkedStatus {
  status: SessionStatus;
  markedUnread: boolean;
}

export interface LiveStatus extends MarkedStatus {
  pending: readonly PendingRequest[];
  tools: readonly ToolInFlight[];
  endAnnounced: boolean;
  starting: boolean;
}

export type StatusChange =
  | { kind: "report"; event: string; facts: HookFacts; viewed: boolean }
  | { kind: "started" }
  | { kind: "exited"; exit: SessionExit | null; asked: boolean }
  | { kind: "viewed"; opened: boolean }
  | { kind: "marked-unread" }
  | { kind: "marked-read" }
  | { kind: "blocked" }
  | { kind: "went-on" }
  | { kind: "interrupted" }
  | { kind: "replied"; viewed: boolean };

const STATUS_REPORT_STATES = ["working", "blocked", "done", "idle"] as const;

export type StatusReportState = (typeof STATUS_REPORT_STATES)[number];

export type SettledStatusReport = Extract<StatusReportState, "done" | "idle">;

export function isBusy(status: SessionStatus): boolean {
  return BUSY_STATUSES.some((busy) => busy === status);
}

export function isSessionEffort(value: string): value is SessionEffort {
  return SESSION_EFFORTS.some((effort) => effort === value);
}

export function isSessionPermissionMode(
  value: string,
): value is SessionPermissionMode {
  return SESSION_PERMISSION_MODES.some((mode) => mode === value);
}

export interface SessionConversationPlace {
  sessionId: string;
  taskId: string;
  agent: AgentName;
  conversationId: string;
  conversationFile: string | null;
  startedAt: Date;
  lastActiveAt: Date;
}

export interface ConversationHold {
  sessionId: string;
  conversationId: string;
  from: Date;
  to: Date | null;
}

export interface HeardConversation {
  sessionId: string;
  conversationId: string;
  lastReplyAt: Date | "never" | "unknown";
  lastEndAt: Date | null;
}

export interface ChangedConversation {
  sessionId: string;
  taskId: string;
  conversationId: string;
  conversationFile: string | null;
  changedAt: Date;
}

export type ConversationPlacesAsk =
  | { sessionIds: readonly string[] }
  | { conversationIds: readonly string[] };

export interface SessionConversation {
  sessionId: string;
  conversationId: string;
  file: string;
  begunAt: Date | null;
}

export interface SessionRetitling {
  from: string;
  to: string;
}

export interface WorkflowScriptCopy {
  stepRunId: string;
  bytes: string;
}

export type WorkflowEnd =
  | { kind: "running" }
  | { kind: "completed"; result: unknown }
  | { kind: "stopped"; status: string }
  | { kind: "unreadable"; reason: string };

export type FirstStart = "awaited" | "turned-off" | "none";

export interface TurnedSession {
  taskId: string;
  gone: boolean;
}

export interface WorkflowEndInput {
  sessionId: string;
  runId: string | null;
  stepRunId: string;
}

export interface WorkflowPhasesOf {
  sessionId: string;
  runId: string;
  stepRunning: boolean;
}
