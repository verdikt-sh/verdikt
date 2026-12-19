import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";

import type { SecretFilePort } from "@repo/core/modules/flow-secret/adapters/secret-file/secret-file.port";

const OWNER_ONLY = 0o600;
const OWNER_ONLY_FOLDER = 0o700;

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && Reflect.get(error, "code") === "ENOENT";
}

export class NodeSecretFileAdapter implements SecretFilePort {
  private writing: Promise<unknown> = Promise.resolve();

  public constructor(private readonly path: string) {}

  public location(): string {
    return this.path;
  }

  public async read(): Promise<string | null> {
    try {
      return await readFile(this.path, "utf8");
    } catch (error) {
      if (isMissingFile(error)) {
        return null;
      }
      throw new Error("The secrets file could not be read", {
        cause: error,
      });
    }
  }

  public write(text: string): Promise<void> {
    const done = this.writing.then(() => this.replace(text));
    this.writing = done.catch(() => null);
    return done;
  }

  private async replace(text: string): Promise<void> {
    const folder = dirname(this.path);
    await mkdir(folder, { recursive: true, mode: OWNER_ONLY_FOLDER });
    await chmod(folder, OWNER_ONLY_FOLDER);
    const temporary = `${this.path}.${String(process.pid)}.tmp`;
    await rm(temporary, { force: true });
    try {
      await writeFile(temporary, text, { mode: OWNER_ONLY, flag: "wx" });
      await rename(temporary, this.path);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }
}
