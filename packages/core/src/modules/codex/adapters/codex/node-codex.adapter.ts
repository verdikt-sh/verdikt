import { readFile, realpath, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import type {
  CodexPort,
  CodexTrustPlaces,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import type { ProcessService } from "@repo/core/modules/process/process.service";

const REPOSITORY = ".git";

const SHARED_REPOSITORY_FILE = "commondir";

const LINKED_REPOSITORY = /^gitdir: (?<folder>.+)$/mu;

export interface NodeCodexOptions {
  processes: Pick<ProcessService, "readOutput">;
  leftoverFolder: string;
}

export class NodeCodexAdapter implements CodexPort {
  public constructor(private readonly options: NodeCodexOptions) {}

  public async stamp(executable: string): Promise<string | null> {
    try {
      const { dev, ino, size, mtimeMs } = await stat(executable);
      return [dev, ino, size, mtimeMs].join(":");
    } catch {
      return null;
    }
  }

  public async printedVersion(
    executable: string,
    { timeoutMs }: { timeoutMs: number },
  ): Promise<string | null> {
    try {
      const { exit, output } = await this.options.processes.readOutput({
        owner: { kind: "agent", id: "codex-version" },
        command: executable,
        args: ["--version"],
        cwd: "/",
        timeoutMs,
      });
      return exit.code === 0 ? output.trim() : null;
    } catch {
      return null;
    }
  }

  public async foldersTrustedAs(folder: string): Promise<CodexTrustPlaces> {
    const real = await realpath(folder);
    const root = await this.rootAbove(real);
    if (root === null) {
      return { folders: [real], mainFolder: real };
    }
    const mainFolder = await this.mainRootOf(root);
    return { folders: [...new Set([real, root, mainFolder])], mainFolder };
  }

  public async discardLeftovers(): Promise<void> {
    await rm(this.options.leftoverFolder, { recursive: true, force: true });
  }

  private async rootAbove(folder: string): Promise<string | null> {
    if ((await this.stamp(join(folder, REPOSITORY))) !== null) {
      return folder;
    }
    const parent = dirname(folder);
    return parent === folder ? null : this.rootAbove(parent);
  }

  private async mainRootOf(root: string): Promise<string> {
    const repository = join(root, REPOSITORY);
    if ((await stat(repository)).isDirectory()) {
      return root;
    }
    const linked = LINKED_REPOSITORY.exec(await readFile(repository, "utf8"));
    const kept = resolve(root, linked?.groups?.folder?.trim() ?? REPOSITORY);
    const sharedFile = join(kept, SHARED_REPOSITORY_FILE);
    if ((await this.stamp(sharedFile)) === null) {
      return root;
    }
    const shared = (await readFile(sharedFile, "utf8")).trim();
    return dirname(resolve(kept, shared));
  }
}
