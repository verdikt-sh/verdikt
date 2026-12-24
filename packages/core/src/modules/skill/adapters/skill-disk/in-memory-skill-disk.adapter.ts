import { basename, dirname, join, relative } from "node:path";

import {
  SKILL_FILE_MAX_BYTES,
  type SkillDiskPort,
  type SkillFolderInput,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import type { SkillFolderRead } from "@repo/core/modules/skill/domain/skill/skill-version.types";
import type { SkillFile } from "@repo/core/modules/skill/domain/skill/skill.types";

export const IN_MEMORY_HOME = "/fake/home";

export class InMemorySkillDiskAdapter implements SkillDiskPort {
  private readonly folders = new Map<string, readonly SkillFile[]>();
  private readonly whole = new Map<string, Readonly<Record<string, string>>>();
  private readonly sources = new Map<string, string>();

  public put(skillsFolder: string, files: readonly SkillFile[]): void {
    this.folders.set(skillsFolder, files);
  }

  public putFolder(
    path: string,
    files: Readonly<Record<string, string>>,
  ): void {
    this.whole.set(path, files);
  }

  public linkFolder(path: string, source: string): void {
    this.sources.set(path, source);
  }

  public folder({
    path,
    linksWithin,
  }: SkillFolderInput): Promise<SkillFolderRead> {
    const at = path.lastIndexOf("/");
    const skill = this.folders
      .get(path.slice(0, at))
      ?.find(({ folder }) => folder === path.slice(at + 1));
    const files = {
      ...(skill === undefined ? {} : { "SKILL.md": skill.text }),
      ...this.whole.get(path),
    };
    const source =
      this.sources.get(path) ?? relative(linksWithin ?? path, path);
    return Promise.resolve(
      Object.keys(files).length === 0
        ? { kind: "unreadable" }
        : {
            kind: "files",
            files: Object.entries(files).map(([name, text]) => ({
              path: name,
              source: join(source, name),
              bytes: new Uint8Array(Buffer.from(text)),
              executable: false,
            })),
          },
    );
  }

  public home(): string {
    return IN_MEMORY_HOME;
  }

  public files(skillsFolder: string): Promise<SkillFile[]> {
    const put = this.folders.get(skillsFolder) ?? [];
    const whole = [...this.whole].flatMap(([path, { "SKILL.md": text }]) =>
      dirname(path) === skillsFolder &&
      text !== undefined &&
      !put.some(({ folder }) => folder === basename(path))
        ? [{ folder: basename(path), text }]
        : [],
    );
    const files = [...put, ...whole];
    return Promise.resolve(
      files.map(({ folder, text }) => ({
        folder,
        text: Buffer.from(text)
          .subarray(0, SKILL_FILE_MAX_BYTES)
          .toString("utf8"),
      })),
    );
  }
}
