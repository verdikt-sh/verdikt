import type { AgentName } from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";

export type AccountState = "signed-in" | "signed-out" | "unknown";

export interface AgentAccountView {
  id: string;
  provider: AgentName;
  own: boolean;
  email: string | null;
  plan: string | null;
  state: AccountState;
  signingIn: boolean;
}

export interface ListedAccount {
  id: string;
  provider: AgentName;
  own: boolean;
  email: string | null;
  plan: string | null;
}

export interface SessionPlace {
  sessionId: string;
  taskId: string;
}

export interface StartingSession extends SessionPlace {
  agent: AgentName;
}

export interface SessionChoice extends SessionPlace {
  spaceId: string;
  accountId: string;
  state: "pending" | "kept";
}

export interface SpaceAccountView {
  spaceId: string;
  provider: AgentName;
  accountId: string | null;
}

export type StartWait = "signed-out" | "not-chosen";

export interface SessionAccountChoice {
  fromAccountId: string;
  toAccountId: string;
}

export interface SessionAccountView {
  sessionId: string;
  accountId: string | null;
  nextAccountId: string | null;
  waiting: StartWait | null;
  choice: SessionAccountChoice | null;
}

export interface AddingAccount {
  accountId: string;
  provider: AgentName;
}

export interface AgentAccountOverview {
  accounts: AgentAccountView[];
  adding: AddingAccount[];
  spaces: SpaceAccountView[];
  sessions: SessionAccountView[];
}

export interface AgentAccountOverviewInput {
  readsSignIns: boolean;
}

export interface AgentAccountOverviewSnapshot {
  overview: AgentAccountOverview;
  next: number;
}

export type SignInFailure =
  | "exited"
  | "timed-out"
  | "not-signed-in"
  | "already-listed"
  | "other-account";

export type SignInChange =
  | { kind: "started" }
  | { kind: "link"; url: string; manualUrl: string | null; opened: boolean }
  | { kind: "signed-in"; accountId: string; email: string | null }
  | { kind: "failed"; reason: SignInFailure; email: string | null }
  | { kind: "cancelled" };

export type RunningSessionsAnswer = "keep" | "restart" | "each";

export interface AddAgentAccountInput {
  provider: AgentName;
}

export interface AddedAgentAccount {
  accountId: string;
}

export interface AgentAccountInput {
  accountId: string;
}

export interface EnterSignInCodeInput extends AgentAccountInput {
  code: string;
}

export interface SpaceChangeInput {
  spaceId: string;
  accountId: string;
}

export interface ChangeSpaceAccountInput extends SpaceChangeInput {
  running: RunningSessionsAnswer;
}

export interface SpaceChangeFacts {
  running: number;
  interrupted: number;
  inFlowRuns: number;
}

export interface ChooseSessionAccountInput {
  sessionId: string;
  accountId: string;
}
