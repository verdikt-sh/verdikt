import { dirname } from "node:path";

import type {
  CommandFolderPort,
  LauncherWriteInput,
  LauncherWritten,
} from "@repo/core/modules/command-install/adapters/command-folder/command-folder.port";
import type { SeenFile } from "@repo/core/modules/command-install/domain/command-launcher/command-launcher.types";

export class InMemoryCommandFolderAdapter implements CommandFolderPort {
  public readonly files = new Map<string, NonNullable<SeenFile>>();
  public readonly readOnly = new Set<string>();

  public see(files: readonly string[]): Promise<SeenFile[]> {
    return Promise.resolve(files.map((file) => this.files.get(file) ?? null));
  }

  public isWritable(folder: string): Promise<boolean> {
    return Promise.resolve(!this.readOnly.has(folder));
  }

  public write({
    file,
    text,
    replaces,
  }: LauncherWriteInput): Promise<LauncherWritten> {
    if (this.readOnly.has(dirname(file))) {
      return Promise.resolve("refused");
    }
    if (!replaces && this.files.has(file)) {
      return Promise.resolve("taken");
    }
    this.files.set(file, { kind: "text", text });
    return Promise.resolve("written");
  }

  public remove(file: string): Promise<boolean> {
    if (this.readOnly.has(dirname(file))) {
      return Promise.resolve(false);
    }
    this.files.delete(file);
    return Promise.resolve(true);
  }
}
