import { randomUUID } from "node:crypto";
import {
  chmod,
  cp,
  mkdir,
  readdir,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";

import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import type {
  SkillPluginInput,
  SkillStorePort,
  SkillStoreUse,
} from "@repo/core/modules/skill/adapters/skill-store/skill-store.port";
import type { SkillFolderFile } from "@repo/core/modules/skill/domain/skill/skill-version.types";

const FOLDER_MODE = 0o700;
const FILE_MODE = 0o600;
const EXECUTABLE_MODE = 0o700;
const TEMPORARY = ".tmp-";
const MANIFEST = join(".claude-plugin", "plugin.json");

interface SkillVersionInput {
  digest: string;
  files: readonly SkillFolderFile[];
}

export interface NodeSkillStoreOptions {
  versions: string;
  plugins: string;
}

export class NodeSkillStoreAdapter implements SkillStorePort {
  private readonly ofDigest = new KeyedQueue();

  public constructor(private readonly folders: NodeSkillStoreOptions) {}

  public save(version: SkillVersionInput): Promise<void> {
    return this.ofDigest.run(version.digest, () => this.saved(version));
  }

  private async saved({ digest, files }: SkillVersionInput): Promise<void> {
    const folder = join(this.folders.versions, digest);
    if (await this.isThere(folder)) {
      const now = new Date();
      await utimes(folder, now, now);
      return;
    }
    await this.placed(folder, async (into) => {
      for (const { path, bytes, executable } of files) {
        const file = join(into, path);
        await mkdir(dirname(file), { recursive: true, mode: FOLDER_MODE });
        await writeFile(file, bytes, { mode: FILE_MODE });
        if (executable) {
          await chmod(file, EXECUTABLE_MODE);
        }
      }
    });
  }

  public async openPlugin({
    id,
    name,
    skills,
  }: SkillPluginInput): Promise<string> {
    const plugin = join(this.folders.plugins, id);
    if (await this.isThere(plugin)) {
      return plugin;
    }
    await this.placed(plugin, async (into) => {
      await mkdir(dirname(join(into, MANIFEST)), { recursive: true });
      await writeFile(
        join(into, MANIFEST),
        JSON.stringify({
          name,
          description: "The skills of a flow run, as they were at its launch.",
          version: "1.0.0",
        }),
      );
      for (const { folder, digest } of skills) {
        await cp(
          join(this.folders.versions, digest),
          join(into, "skills", folder),
          { recursive: true },
        );
      }
    });
    return plugin;
  }

  public async closePlugin(id: string): Promise<void> {
    await rm(join(this.folders.plugins, id), { recursive: true, force: true });
  }

  public async keepPlugins(ids: ReadonlySet<string>): Promise<void> {
    for (const id of await this.entriesOf(this.folders.plugins)) {
      if (!ids.has(id)) {
        await this.closePlugin(id);
      }
    }
  }

  public async keepVersions({
    digests,
    savedBefore,
  }: SkillStoreUse): Promise<void> {
    for (const digest of await this.entriesOf(this.folders.versions)) {
      const folder = join(this.folders.versions, digest);
      if (!digests.has(digest)) {
        await this.ofDigest.run(digest, async () => {
          const savedAt = await this.savedAt(folder);
          if (savedAt !== null && savedAt < savedBefore) {
            await rm(folder, { recursive: true, force: true });
          }
        });
      }
    }
  }

  private async placed(
    folder: string,
    write: (into: string) => Promise<void>,
  ): Promise<void> {
    const into = join(dirname(folder), `${TEMPORARY}${randomUUID()}`);
    await mkdir(into, { recursive: true, mode: FOLDER_MODE });
    try {
      await write(into);
      await rename(into, folder);
    } catch (error) {
      await rm(into, { recursive: true, force: true });
      if (!(await this.isThere(folder))) {
        throw error;
      }
    }
  }

  private async savedAt(folder: string): Promise<Date | null> {
    try {
      return (await stat(folder)).mtime;
    } catch (error) {
      if (isNotThere(error)) {
        return null;
      }
      throw error;
    }
  }

  private async isThere(folder: string): Promise<boolean> {
    try {
      return (await stat(folder)).isDirectory();
    } catch (error) {
      if (isNotThere(error)) {
        return false;
      }
      throw error;
    }
  }

  private async entriesOf(folder: string): Promise<string[]> {
    try {
      return await readdir(folder);
    } catch (error) {
      if (isNotThere(error)) {
        return [];
      }
      throw error;
    }
  }
}
