export const SCRIPT_DISK_PORT = Symbol("SCRIPT_DISK_PORT");

export type ScriptUnreadableReason =
  | "not-a-file"
  | "too-big"
  | "not-utf8"
  | "unreadable";

export type ScriptFile =
  | { kind: "found"; content: string }
  | { kind: "absent" }
  | { kind: "unreadable"; reason: ScriptUnreadableReason };

export interface ScriptFileInput {
  worktree: string;
  path: string;
}

export interface ScriptWriteInput extends ScriptFileInput {
  content: string;
}

export interface ScriptCopyInput {
  name: string;
  content: string;
}

export interface ScriptCopy {
  folder: string;
  path: string;
}

export interface ScriptDiskPort {
  read(input: ScriptFileInput): Promise<ScriptFile>;
  shown(path: string): string;
  scratch(): Promise<string>;
  writeScript(input: ScriptWriteInput): Promise<boolean>;
  copyOf(input: ScriptCopyInput): Promise<ScriptCopy>;
  discard(folder: string): Promise<void>;
}
