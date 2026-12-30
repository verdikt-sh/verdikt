export type OpenInAppKind = "editor" | "finder" | "terminal";

export interface OpenInAppItem {
  id: string;
  kind: OpenInAppKind;
  name: string;
  hidden: boolean;
}

export interface CustomCommandItem {
  id: string;
  kind: "command";
  name: string;
  command: string;
}

export type OpenInItem = OpenInAppItem | CustomCommandItem;

export interface OpenInApp {
  id: string;
  name: string;
  kind: OpenInAppKind;
  bundleId: string | null;
  command: string | null;
}

export interface OpenInCatalog {
  apps: readonly OpenInApp[];
  fileManager: OpenInApp;
  reveal: "select" | "folder";
}

export type OpenInEntry =
  | { kind: "app"; id: string; hidden: boolean }
  | { kind: "command"; id: string; name: string; command: string };

export type LaunchTarget = OpenInApp | CustomCommandItem;

export interface ResolvedPath {
  real: string;
  kind: "file" | "directory";
}

export interface InspectedPath extends ResolvedPath {
  isExecutable: boolean;
  firstBytes: string;
}

export interface LaunchPlan {
  itemId: string;
  program: "open" | "shell" | "app";
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

export type LaunchOutcome =
  | { state: "running" }
  | { state: "exited"; code: number | null }
  | { state: "missing" };
