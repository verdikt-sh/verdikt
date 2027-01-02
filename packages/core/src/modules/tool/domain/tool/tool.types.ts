export const SCRIPT_EXTENSIONS = [
  ".sh",
  ".py",
  ".js",
  ".mjs",
  ".ts",
  ".rb",
] as const;

export type ScriptExtension = (typeof SCRIPT_EXTENSIONS)[number];

export type ToolFileKind =
  | "script"
  | "module"
  | "maybe-script"
  | "helper"
  | "packages"
  | "ignored";

export type ToolLevel = "project" | "personal";

export type ToolLanguage = "py" | "ts" | "sh" | "js" | "rb";

export interface ToolRunner {
  language: ToolLanguage | null;
  runsWith: string;
}

export const TOOL_INPUT_TYPES = [
  "text",
  "number",
  "choice",
  "file",
  "switch",
] as const;

export type ToolInputType = (typeof TOOL_INPUT_TYPES)[number];

export interface ToolInput {
  name: string;
  type: ToolInputType;
  required: boolean;
  default: string | null;
  options: string[];
  min: number | null;
  max: number | null;
  many: boolean;
  description: string | null;
}

export const TOOL_OUTPUT_TYPES = ["url", "text", "file", "summary"] as const;

export type ToolOutputType = (typeof TOOL_OUTPUT_TYPES)[number];

export interface ToolOutput {
  name: string;
  type: ToolOutputType;
  required: boolean;
}

export const TOOL_CONFIRMS = ["none", "once", "always"] as const;

export type ToolConfirm = (typeof TOOL_CONFIRMS)[number];

export const TOOL_KEYS = [
  "inputs",
  "outputs",
  "secrets",
  "confirm",
  "timeout",
  "notifier",
  "trigger",
] as const;

export type ToolKey = (typeof TOOL_KEYS)[number];

export const DEFAULT_TOOL_TIMEOUT_MS = 10 * 60 * 1000;

export interface HeaderProblem {
  reason: string;
  line: number;
}

export interface ToolValues {
  inputs: ToolInput[];
  outputs: ToolOutput[];
  secrets: string[];
  confirm: ToolConfirm;
  timeoutMs: number;
  notifier: boolean;
  trigger: boolean;
}

export interface ToolHeader extends ToolValues {
  description: string | null;
  problem: HeaderProblem | null;
}

export type ToolFileContent =
  | { kind: "text"; content: string }
  | {
      kind: "hidden";
      why: "link" | "not-text" | "packages" | "too-big" | "unreadable";
      sha256: string | null;
    };

export interface ToolHelper {
  path: string;
  read: ToolFileContent;
}

export interface ReadTool {
  name: string;
  path: string;
  real: string;
  files: string[];
  content: string;
  modifiedAt: Date;
  runner: ToolRunner;
  header: ToolHeader;
  problem: { reason: string; line: number | null } | null;
  helpers: ToolHelper[];
  fingerprint: string;
}

export interface ToolsCommittedAt {
  root: string;
  commit: string;
}

export interface ToolsReadAt {
  root: string;
  commit: string | null;
}

export interface ToolVersion {
  name: string;
  level: ToolLevel;
  fingerprint: string;
}

export interface OfferedTool extends ToolVersion {
  files: string[];
  inputs: ToolInput[];
  outputs: ToolOutput[];
  problem: string | null;
  read: ReadTool;
  at: ToolsReadAt;
}
