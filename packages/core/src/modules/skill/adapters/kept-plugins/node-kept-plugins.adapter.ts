import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";

import type {
  KeptPlugin,
  KeptPluginsPort,
} from "@repo/core/modules/skill/adapters/kept-plugins/kept-plugins.port";
import { z } from "zod";

const PLUGIN_MANIFEST = join(".claude-plugin", "plugin.json");
const NAMESPACE = /^[\w.-]{1,64}$/u;
const DEEPEST_CLONE = 3;

const manifestSchema = z.looseObject({ name: z.string().regex(NAMESPACE) });

async function foldersIn(parent: string): Promise<string[]> {
  try {
    const entries = await readdir(parent, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map(({ name }) => join(parent, name))
      .toSorted();
  } catch {
    return [];
  }
}

async function isClone(folder: string): Promise<boolean> {
  try {
    return (await stat(join(folder, ".git"))).isDirectory();
  } catch {
    return false;
  }
}

async function namespaceOf(folder: string): Promise<string> {
  try {
    const manifest: unknown = JSON.parse(
      await readFile(join(folder, PLUGIN_MANIFEST), "utf8"),
    );
    return manifestSchema.parse(manifest).name;
  } catch {
    return basename(folder);
  }
}

export class NodeKeptPluginsAdapter implements KeptPluginsPort {
  public constructor(private readonly root: string) {}

  public list(): Promise<KeptPlugin[]> {
    return this.clonesIn(this.root, DEEPEST_CLONE);
  }

  private async clonesIn(
    parent: string,
    levels: number,
  ): Promise<KeptPlugin[]> {
    if (levels === 0) {
      return [];
    }
    const found = await Promise.all(
      (await foldersIn(parent)).map(async (folder) =>
        (await isClone(folder))
          ? [{ namespace: await namespaceOf(folder), folder }]
          : this.clonesIn(folder, levels - 1),
      ),
    );
    return found.flat();
  }
}
