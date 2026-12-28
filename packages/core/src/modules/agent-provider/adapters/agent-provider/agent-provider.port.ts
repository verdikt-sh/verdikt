import type {
  AgentPrices,
  TokenReading,
} from "@repo/core/modules/agent-provider/domain/agent/agent-cost.types";
import type {
  AgentAsk,
  AgentCommandDoor,
  AgentDescription,
  AgentEffort,
  AgentEvent,
  AgentPermissionMode,
  AgentStart,
  AgentStartConversation,
  AgentStop,
  AgentUnattendedRun,
  ClosingMessageReading,
  ConversationMessage,
  HookFacts,
  MessageUsage,
  TranscriptMessage,
  UnhookedReport,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export type {
  AgentPrices,
  ReplyTokens,
  TokenCounts,
  TokenReading,
  UnreadReplies,
  MissingConversation,
  ModelPrice,
} from "@repo/core/modules/agent-provider/domain/agent/agent-cost.types";
export type {
  AgentAsk,
  AgentEffort,
  AgentEvent,
  AgentHooks,
  AgentPermissionMode,
  AgentStart,
  AgentStartConversation,
  AgentStop,
  AgentUnattendedRun,
  ClosingMessage,
  ClosingMessageReading,
  ConversationMessage,
  HookFacts,
  MessageUsage,
  SkillCallFacts,
  TranscriptMessage,
  UnhookedReport,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export const AGENT_PROVIDERS = Symbol("AGENT_PROVIDERS");

export interface AgentInstallation {
  path: string;
  version: string | null;
}

export interface AgentModel {
  value: string;
  displayName: string;
  description: string | null;
  effortLevels: readonly AgentEffort[];
  supportsFastMode: boolean;
  isDefault: boolean;
  disabled: boolean;
  version: string | null;
  older: boolean;
  resolvedModel: string | null;
}

export interface AgentModelList {
  models: readonly AgentModel[];
  complete: boolean;
  hooksOff: boolean;
}

export interface AgentModels {
  list(options: { fresh: boolean }): Promise<AgentModelList>;
}

export type AgentSignInState = "signed-in" | "signed-out" | "unknown";

export interface AgentSignIn {
  command: string;
  state(): Promise<AgentSignInState>;
}

export interface AgentPrintRequest {
  size: "small" | "medium";
  system: string;
  answerLanguage: string;
  prompt: string;
  timeoutMs: number;
  queue: string;
  env: Readonly<Record<string, string>>;
  maxBytes: number;
  isolated: boolean;
  signal: AbortSignal | null;
}

export interface AgentLaunch {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface AgentSessionLaunch extends AgentLaunch {
  tellsStatus: boolean;
}

export interface AgentChoice {
  model: string;
  effort: AgentEffort;
  fastMode: boolean;
}

export interface ReadyAgent {
  version: string | null;
  effort: AgentEffort | null;
  launch(start: AgentStart): Promise<AgentSessionLaunch>;
}

export interface AgentReport {
  event: AgentEvent | null;
  facts: HookFacts;
  ask: AgentAsk | null;
  stop: AgentStop;
}

export interface AgentStatus {
  namesOf(event: AgentEvent): readonly string[];
  read(event: string, body: unknown): AgentReport;
}

export interface CarriedConversation {
  file: string;
  folders: readonly { from: string; to: string }[];
}

export interface AgentConversation {
  readonly namedBy: "verdikt" | "agent";
  folder(): string;
  isNamed(inside: readonly string[], conversationId: string): boolean;
  carriedTo(folder: string, file: string): CarriedConversation | null;
  turnIn(line: string): TranscriptMessage | null;
  saidIn(line: string): ConversationMessage | null;
  usageIn(line: string): MessageUsage | null;
  readonly unhookedIn: ((line: string) => UnhookedReport | null) | null;
}

export interface AgentSkill {
  name: string;
  description: string | null;
  level: "project" | "personal";
  file: string | null;
}

export type AgentSkillSource =
  | {
      from: "folders";
      project: string;
      personal(home: string): Promise<string>;
    }
  | {
      from: "agent";
      list(folder: string): Promise<readonly AgentSkill[] | null>;
    };

export interface AgentSkills {
  readonly sign: string;
  readonly source: AgentSkillSource;
}

export interface AgentSessions {
  prepare(choice: AgentChoice): Promise<ReadyAgent>;
  readonly status: AgentStatus | null;
  readonly conversation: AgentConversation | null;
  readonly resumes: boolean;
  readonly locksFolder: boolean;
  readonly commandDoor: AgentCommandDoor | null;
  readonly skills: AgentSkills | null;
}

export interface EndedRun {
  runId: string;
  conversationId: string;
  conversationsFolder: string | null;
}

export interface UnattendedPlace {
  folder: string;
  accountEnv: Readonly<Record<string, string>>;
}

export interface AgentUnattendedRuns {
  start(run: AgentUnattendedRun): Promise<AgentLaunch>;
  closingMessage(run: EndedRun): Promise<ClosingMessageReading>;
  discard(runId: string): Promise<void>;
  confinesOf(mode: AgentPermissionMode): AgentPermissionMode | null;
  noticeIn(place: UnattendedPlace): Promise<string | null>;
  refusalIn(
    place: UnattendedPlace,
    conversation: AgentStartConversation,
  ): Promise<string | null>;
  readonly runsCommand: boolean;
}

export interface UnlocatedSession {
  sessionId: string;
  startedAt: Date;
}

export interface AgentTokenSource {
  conversationFilesOf(
    sessions: readonly UnlocatedSession[],
    folders: readonly string[],
  ): Promise<ReadonlyMap<string, string>>;
  readings(
    conversationFile: string,
    cursor: string | null,
  ): AsyncIterable<TokenReading>;
}

export interface AgentCost {
  readonly tokens: AgentTokenSource;
  readonly prices: AgentPrices;
}

export interface AgentPrint {
  answer(request: AgentPrintRequest): Promise<string | null>;
  readonly writesTitles: boolean;
}

export interface AgentProviderPort {
  readonly description: AgentDescription;
  find(): Promise<AgentInstallation | null>;
  readonly models: AgentModels | null;
  readonly sessions: AgentSessions | null;
  readonly unattended: AgentUnattendedRuns | null;
  readonly signIn: AgentSignIn | null;
  readonly print: AgentPrint | null;
  readonly cost: AgentCost | null;
}
