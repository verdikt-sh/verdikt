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

  public put(skillsFolder: string, files: readonly SkillFile[]): void {
    this.folders.set(skillsFolder, files);
  }

  public putFolder(
    path: string,
    files: Readonly<Record<string, string>>,
  ): void {
    this.whole.set(path, files);
  }

  public folder({ path }: SkillFolderInput): Promise<SkillFolderRead> {
    const at = path.lastIndexOf("/");
    const skill = this.folders
      .get(path.slice(0, at))
      ?.find(({ folder }) => folder === path.slice(at + 1));
    const files = {
      ...(skill === undefined ? {} : { "SKILL.md": skill.text }),
      ...this.whole.get(path),
    };
    return Promise.resolve(
      Object.keys(files).length === 0
        ? { kind: "unreadable" }
        : {
            kind: "files",
            files: Object.entries(files).map(([name, text]) => ({
              path: name,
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
    const files = this.folders.get(skillsFolder) ?? [];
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
