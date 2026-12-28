import { randomUUID } from "node:crypto";
import {
  access,
  chmod,
  constants,
  link,
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import type {
  CommandFolderPort,
  LauncherWriteInput,
  LauncherWritten,
} from "@repo/core/modules/command-install/adapters/command-folder/command-folder.port";
import type { SeenFile } from "@repo/core/modules/command-install/domain/command-launcher/command-launcher.types";

const EXECUTABLE = 0o755;
const LAUNCHER_MAX_BYTES = 16 * 1024;

function codeOf(error: unknown): unknown {
  return Reflect.get(Object(error), "code");
}

export class NodeCommandFolderAdapter implements CommandFolderPort {
  public see(files: readonly string[]): Promise<SeenFile[]> {
    return Promise.all(files.map((file) => this.seen(file)));
  }

  public async isWritable(folder: string): Promise<boolean> {
    try {
      await access(folder, constants.W_OK);
      return true;
    } catch {
      return false;
    }
  }

  public async write({
    file,
    text,
    replaces,
  }: LauncherWriteInput): Promise<LauncherWritten> {
    const folder = dirname(file);
    const draft = join(folder, `.verdikt-${randomUUID()}`);
    try {
      await mkdir(folder, { recursive: true });
      await writeFile(draft, text, { flag: "wx", mode: EXECUTABLE });
      await chmod(draft, EXECUTABLE);
      await (replaces ? rename(draft, file) : link(draft, file));
      return "written";
    } catch (error) {
      return codeOf(error) === "EEXIST" ? "taken" : "refused";
    } finally {
      await rm(draft, { force: true }).catch(() => null);
    }
  }

  public async remove(file: string): Promise<boolean> {
    try {
      await rm(file, { force: true });
      return true;
    } catch {
      return false;
    }
  }

  private async seen(file: string): Promise<SeenFile> {
    try {
      const { size, ...info } = await lstat(file).then((stats) => ({
        size: stats.size,
        isFile: stats.isFile(),
      }));
      return info.isFile && size <= LAUNCHER_MAX_BYTES
        ? { kind: "text", text: await readFile(file, "utf8") }
        : { kind: "other" };
    } catch (error) {
      const code = codeOf(error);
      return code === "ENOENT" || code === "ENOTDIR" ? null : { kind: "other" };
    }
  }
}
