import type { MessagePortEnd } from "@repo/core/libs/process/message-port";
import type { ProcessExit } from "@repo/core/modules/process/adapters/process/process.port";
import type {
  PtySize,
  PtySpawnInput,
} from "@repo/core/modules/pty/adapters/pty/pty.port";

export const PTY_RUNTIME_PORT = Symbol("PTY_RUNTIME_PORT");

export type TerminalPort = MessagePortEnd;

export const PTY_STATUS_REPORTS = [
  "idle",
  "working",
  "done",
  "blocked",
] as const;

export type PtyStatusReport = (typeof PTY_STATUS_REPORTS)[number];

export interface PtyExitFrame {
  exit: { code: number | null; signal: string | null };
}

export interface PtyRuntimeSpawnInput extends PtySpawnInput {
  terminalId: string;
  terminalPort: TerminalPort | null;
  onPortClosed: () => void;
  onStatusReport?: ((report: PtyStatusReport) => void) | undefined;
  onLastScreen?: ((screen: string) => void) | undefined;
}

export interface SpawnedPty {
  pid: number;
  exited: Promise<ProcessExit>;
  beforeStop(): Promise<void>;
  resize(size: PtySize): void;
  attach(terminalPort: TerminalPort): void;
  dispose(): void;
}

export interface PtyRuntimePort {
  spawn(input: PtyRuntimeSpawnInput): Promise<SpawnedPty>;
}
