import type { SeenFile } from "@repo/core/modules/command-install/domain/command-launcher/command-launcher.types";

export const COMMAND_FOLDER_PORT = Symbol("COMMAND_FOLDER_PORT");

export type LauncherWritten = "written" | "taken" | "refused";

export interface LauncherWriteInput {
  file: string;
  text: string;
  replaces: boolean;
}

export interface CommandFolderPort {
  see(files: readonly string[]): Promise<SeenFile[]>;
  isWritable(folder: string): Promise<boolean>;
  write(input: LauncherWriteInput): Promise<LauncherWritten>;
  remove(file: string): Promise<boolean>;
}
