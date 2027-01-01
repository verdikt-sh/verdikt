import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import type {
  ProcessRow,
  ProcessSignal,
  SignalOutcome,
  SignalTarget,
} from "@repo/core/libs/process/process-tree";

export const PROCESS_PORT = Symbol("PROCESS_PORT");

export class ProcessCwdInvalidException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.PROCESS_CWD_INVALID;
}

export interface SpawnInput {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

export interface ProcessExit {
  code: number | null;
  signal: string | null;
  error: string | null;
}

export interface SpawnedProcess {
  pid: number;
  exited: Promise<ProcessExit>;
}

export interface SpawnReadingInput extends SpawnInput {
  maxBytes: number;
}

export interface ReadingProcess extends SpawnedProcess {
  output: Promise<string>;
}

export interface SpawnCapturingInput extends SpawnInput {
  maxBytes: number;
  input?: Uint8Array;
  onStderr?: (bytes: Uint8Array) => void;
}

export interface CapturedOutput {
  output: Uint8Array;
  stderr: Uint8Array;
  truncated: boolean;
}

export interface CapturingProcess extends SpawnedProcess {
  output: Promise<CapturedOutput>;
}

export interface OutputPiece {
  stream: "out" | "err";
  bytes: Uint8Array;
}

export interface SpawnFollowingInput extends SpawnInput {
  onOutput: (piece: OutputPiece) => void;
  input?: string | undefined;
}

export type SpawnDialogueInput = Omit<SpawnFollowingInput, "input">;

export interface DialogueProcess extends SpawnedProcess {
  write(text: string): void;
  end(): void;
}

export interface ProcessDetails {
  command: string | null;
  cwd: string | null;
  marker: string | null;
}

export interface ProcessPort {
  spawn(input: SpawnInput): Promise<SpawnedProcess>;
  spawnReading(input: SpawnReadingInput): Promise<ReadingProcess>;
  spawnCapturing(input: SpawnCapturingInput): Promise<CapturingProcess>;
  spawnFollowing(input: SpawnFollowingInput): Promise<SpawnedProcess>;
  spawnDialogue(input: SpawnDialogueInput): Promise<DialogueProcess>;
  readTable(): Promise<ProcessRow[]>;
  signal(target: SignalTarget, signal: ProcessSignal): SignalOutcome;
  inspect(pid: number, markerName: string): ProcessDetails;
  peerOf(socketFd: number): Promise<number | null>;
  isDirectory(path: string): Promise<boolean>;
  selfPid(): number;
  bootTimeSeconds(): number;
  nowSeconds(): number;
}
