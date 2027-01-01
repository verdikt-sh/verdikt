import type {
  ProcessIdentity,
  ProcessTree,
} from "@repo/core/libs/process/process-tree";

export const PROCESS_REGISTRY_PORT = Symbol("PROCESS_REGISTRY_PORT");

export interface ProcessOwner {
  kind:
    | "session"
    | "worktree"
    | "terminal"
    | "open-in"
    | "claude-code"
    | "agent"
    | "server"
    | "git"
    | "worktree-files"
    | "account-name"
    | "problem-report"
    | "load"
    | "flow-step"
    | "flow-suggest"
    | "flow-refresh"
    | "flow-notify"
    | "flow-step-test"
    | "tool-call"
    | "mcp-server"
    | "variant-clone"
    | "stored-files"
    | "lane-worktree"
    | "claude-account"
    | "agent-account";
  id: string;
}

export interface RegisteredProcess {
  id: string;
  owner: ProcessOwner;
  cwd: string;
  tree: ProcessTree;
}

export interface ProcessIntent {
  id: string;
  owner: ProcessOwner;
  cwd: string;
}

export interface SuspectProcess extends ProcessIdentity {
  command: string | null;
  cwd: string;
}

export interface ProcessRegistryState {
  bootTimeSeconds: number;
  processes: RegisteredProcess[];
  intents: ProcessIntent[];
  suspects: SuspectProcess[];
}

export interface ProcessRegistryRead {
  state: ProcessRegistryState | null;
  problem: string | null;
}

export interface ProcessRegistryPort {
  read(): ProcessRegistryRead;
  write(state: ProcessRegistryState): void;
}
