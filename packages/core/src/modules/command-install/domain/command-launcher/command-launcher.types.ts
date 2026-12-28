export type CommandLauncherState =
  | "absent"
  | "installed"
  | "moved"
  | "in-the-way";

export interface CommandLauncher {
  name: string;
  state: CommandLauncherState;
  file: string;
  onPath: boolean;
  pathLine: string | null;
}

export interface CommandLauncherTarget {
  name: string;
  executable: string;
  client: string;
  dataFolder: string;
  opens: boolean;
}

export type SeenFile =
  | { kind: "text"; text: string }
  | { kind: "other" }
  | null;
