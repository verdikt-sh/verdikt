import type {
  FlowFile,
  ScriptPresence,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export const FLOW_DISK_PORT = Symbol("FLOW_DISK_PORT");

export const FLOW_FILE_MAX_BYTES = 64 * 1024;

export interface ScriptAtInput {
  place: string;
  path: string;
}

export interface NewFileInput extends ScriptAtInput {
  text?: string;
}

export interface ScriptFound {
  kind: ScriptPresence;
}

export type ScriptBytes =
  | { kind: "file"; bytes: Uint8Array }
  | { kind: "link" | "missing" | "other" | "too-big" | "unreadable" };

export const ABSENT_DIGEST = "absent";

export interface FlowText {
  file: string;
  text: string;
}

export interface FlowDiskPort {
  home(): string;
  files(flowsFolder: string): Promise<FlowFile[]>;
  parsed(flow: FlowText): FlowFile | null;
  stepTexts(flow: FlowText): string[];
  scriptAt(input: ScriptAtInput): Promise<ScriptFound>;
  readScript(input: ScriptAtInput): Promise<ScriptBytes>;
  digestOf(input: ScriptAtInput): Promise<string | null>;
  canReplace(input: ScriptAtInput): Promise<boolean>;
  removeFile(input: ScriptAtInput): Promise<boolean>;
  makeFolder(path: string): Promise<boolean>;
  createFile(input: NewFileInput): Promise<boolean>;
}
