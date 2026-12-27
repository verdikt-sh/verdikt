import type { ToolFileContent } from "@repo/core/modules/tool/domain/tool/tool.types";

export const CLOSED_FOLDER_VERSION = "closed folder";
export const TOOL_DISK_PORT = Symbol("TOOL_DISK_PORT");

export interface ToolFolderInput {
  folder: string;
  keep: (path: string) => boolean;
  isClosed: (path: string) => boolean;
}

export interface ToolFileEntry {
  path: string;
  real: string;
  version: string;
  modifiedAt: Date;
  isOutside: boolean;
}

export interface ToolFileAsk {
  path: string;
  as: "script" | "module" | "maybe-script" | "helper";
}

export interface ToolFilesInput {
  folder: string;
  files: readonly ToolFileAsk[];
}

export interface ToolFileInput {
  folder: string;
  path: string;
}

export interface NewToolFile extends ToolFileInput {
  content: string;
}

export type ToolCreation = "created" | "taken" | "outside" | "failed";

export type ToolRemoval = "removed" | "linked" | "failed";

export interface ToolDiskPort {
  home(): string;
  scan(input: ToolFolderInput): Promise<ToolFileEntry[]>;
  read(input: ToolFilesInput): Promise<Map<string, ToolFileContent>>;
  create(input: NewToolFile): Promise<ToolCreation>;
  remove(input: ToolFileInput): Promise<ToolRemoval>;
}
