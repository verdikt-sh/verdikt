import type {
  ProcessIdentity,
  ProcessRow,
} from "@repo/core/libs/process/process-tree";
import type {
  ProcessOwner,
  RegisteredProcess,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import type {
  OutputPiece,
  ProcessExit,
} from "@repo/core/modules/process/adapters/process/process.port";
import type { ReapOutcome } from "@repo/core/modules/process/services/process-reaper/process-reaper.service";

export type { OutputPiece, ProcessIdentity, ProcessOwner, ProcessRow };

export interface OwnedProcesses {
  owner: ProcessOwner;
  members: ProcessIdentity[];
}

export interface ProcessSnapshot {
  rows: ProcessRow[];
  owned: OwnedProcesses[];
}

export interface FolderClosure {
  folders: readonly string[];
  apart: readonly ProcessOwner["kind"][];
}

export type AfterExit = "reap" | "keep";

export interface StartProcessInput {
  owner: ProcessOwner;
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
  afterExit?: AfterExit;
  timeoutMs?: number;
  signal?: AbortSignal;
  beforeSpawn?: () => Promise<void>;
  onOutput?: (piece: OutputPiece) => void;
  input?: string;
}

export interface ManagedProcess {
  id: string;
  pid: number;
  exited: Promise<ProcessExit>;
}

export interface StartedProcess extends ManagedProcess {
  environment: Record<string, string>;
  timedOut: () => boolean;
}

export type StartThroughInput = Omit<
  StartProcessInput,
  "command" | "args" | "onOutput" | "input"
> & {
  beforeStop?: () => Promise<void>;
  runsInPty?: boolean;
  beforeShell?: boolean;
};

export type ReadOutputInput = Pick<
  StartProcessInput,
  "owner" | "command" | "args" | "cwd" | "signal"
> & { timeoutMs: number };

export type DialogueInput = Pick<
  StartProcessInput,
  "owner" | "command" | "args" | "cwd" | "env"
> & {
  timeoutMs: number;
  onOutput: (piece: OutputPiece) => void;
};

export interface Dialogue extends ManagedProcess {
  write(text: string): void;
  end(): void;
}

export interface ProcessOutput {
  exit: ProcessExit;
  output: string;
}

export interface RunInput {
  owner: ProcessOwner;
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  timeoutMs: number;
  maxBytes: number;
  beforeShell?: boolean;
  input?: Uint8Array;
  signal?: AbortSignal;
}

export interface RunOutput {
  exit: ProcessExit;
  output: Uint8Array;
  stderr: Uint8Array;
  truncated: boolean;
  timedOut: boolean;
}

export interface SpawnedProcess {
  pid: number;
  exited: Promise<ProcessExit>;
}

export type Launched<T extends SpawnedProcess> = T & {
  id: string;
  timedOut: () => boolean;
};

export type Spawner<T extends SpawnedProcess> = (
  env: Record<string, string>,
  id: string,
) => Promise<T>;

export interface ProcessRecord extends RegisteredProcess {
  groups: number[];
  rootExited: boolean;
  beforeStop: (() => Promise<void>) | null;
  runsInPty: boolean;
  reaping: Promise<ReapOutcome> | null;
  timeout: NodeJS.Timeout | null;
  timedOut: boolean;
  adoptedAt: number | null;
}
