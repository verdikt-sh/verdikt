import type {
  SkillPluginInput,
  SkillStorePort,
  SkillStoreUse,
} from "@repo/core/modules/skill/adapters/skill-store/skill-store.port";
import type { SkillFolderFile } from "@repo/core/modules/skill/domain/skill/skill-version.types";

const PLUGINS = "/fake/run-skills";

export class InMemorySkillStoreAdapter implements SkillStorePort {
  private readonly versions = new Map<
    string,
    { files: readonly SkillFolderFile[]; savedAt: Date }
  >();
  private readonly plugins = new Map<string, ReadonlyMap<string, string>>();

  public save({
    digest,
    files,
  }: {
    digest: string;
    files: readonly SkillFolderFile[];
  }): Promise<void> {
    this.versions.set(digest, { files, savedAt: new Date() });
    return Promise.resolve();
  }

  public openPlugin({ id, skills }: SkillPluginInput): Promise<string> {
    if (!this.plugins.has(id)) {
      const files = new Map<string, string>();
      for (const { folder, digest } of skills) {
        const version = this.versions.get(digest);
        if (version === undefined) {
          return Promise.reject(new Error(`no skill version ${digest}`));
        }
        for (const { path, bytes } of version.files) {
          files.set(
            `skills/${folder}/${path}`,
            Buffer.from(bytes).toString("utf8"),
          );
        }
      }
      this.plugins.set(id, files);
    }
    return Promise.resolve(`${PLUGINS}/${id}`);
  }

  public closePlugin(id: string): Promise<void> {
    this.plugins.delete(id);
    return Promise.resolve();
  }

  public keepPlugins(ids: ReadonlySet<string>): Promise<void> {
    for (const id of this.plugins.keys()) {
      if (!ids.has(id)) {
        this.plugins.delete(id);
      }
    }
    return Promise.resolve();
  }

  public keepVersions({ digests, savedBefore }: SkillStoreUse): Promise<void> {
    for (const [digest, { savedAt }] of this.versions) {
      if (!digests.has(digest) && savedAt < savedBefore) {
        this.versions.delete(digest);
      }
    }
    return Promise.resolve();
  }

  public fileIn(plugin: string, path: string): string | null {
    const id = plugin.slice(PLUGINS.length + 1);
    return this.plugins.get(id)?.get(path) ?? null;
  }

  public digests(): string[] {
    return [...this.versions.keys()];
  }

  public openPlugins(): string[] {
    return [...this.plugins.keys()];
  }
}
