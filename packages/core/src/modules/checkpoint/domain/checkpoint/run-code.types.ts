import type { RunPlace } from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";

export type CodeSource = "worktree" | "checkpoint";

export interface RunsOfTask {
  taskId: string;
  runs: readonly string[];
}

export interface RunCodeInput extends RunsOfTask {
  runKey: string;
  against: string | null;
}

export interface RunCodeAt {
  runKey: string;
  branch: string | null;
  source: CodeSource | null;
}

export interface RunCodeCounts {
  runKey: string;
  files: number;
  added: number;
  removed: number;
  uncommitted: number;
  documents: number;
}

export interface RunCodeFile {
  path: string;
  change: "added" | "modified" | "deleted";
  added: number | null;
  removed: number | null;
  committed: boolean | null;
}

export interface RunDocument {
  name: string;
  path: string;
  onDisk: string | null;
}

export interface CodeRange {
  from: string;
  to: string;
}

export interface RunCode extends CodeRange {
  files: RunCodeFile[];
  documents: RunDocument[];
}

export interface CodeFileInput extends CodeRange {
  taskId: string;
  path: string;
}

export type CodeFile =
  | { kind: "text"; before: string; after: string }
  | { kind: "binary" }
  | { kind: "large" }
  | { kind: "no-content" };

export interface KeptCode extends RunPlace {
  commit: string;
  head: string;
}
