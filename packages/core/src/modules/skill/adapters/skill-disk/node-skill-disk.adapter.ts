import { open, readdir, readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";

import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import { sameName } from "@repo/core/libs/fs/script-file";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import {
  SKILL_FILE_MAX_BYTES,
  type SkillDiskPort,
  type SkillFolderInput,
  type SkillPathInput,
} from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import {
  isLeftOut,
  SKILL_FOLDER_MAX_BYTES,
  SKILL_FOLDER_MAX_FILES,
} from "@repo/core/modules/skill/domain/services/skill-version/skill-version.domain-service";
import type {
  PlacedSkillFile,
  SkillFolderRead,
} from "@repo/core/modules/skill/domain/skill/skill-version.types";
import type { SkillFile } from "@repo/core/modules/skill/domain/skill/skill.types";

const SKILL_FILE = "SKILL.md";

function codeOf(error: unknown): string | null {
  const code: unknown =
    error instanceof Error ? Reflect.get(error, "code") : null;
  return typeof code === "string" ? code : null;
}

async function readStart(path: string): Promise<string> {
  const handle = await open(path, "r");
  try {
    const buffer = Buffer.alloc(SKILL_FILE_MAX_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, SKILL_FILE_MAX_BYTES, 0);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await handle.close();
  }
}

const OWNER_RUNS = 0o100;

interface FolderVisit {
  at: string;
  shownAs: string;
  above: readonly string[];
  linked: boolean;
}

function shownFrom(folder: string, path: string): string {
  return relative(folder, path).split(sep).join("/");
}

function isInside(folder: string, path: string): boolean {
  return path === folder || path.startsWith(`${folder}${sep}`);
}

export class NodeSkillDiskAdapter implements SkillDiskPort {
  public constructor(private readonly logger: Pick<LoggerPort, "warn">) {}

  public home(): string {
    return homedir();
  }

  public async files(skillsFolder: string): Promise<SkillFile[]> {
    const folders = await this.entriesOf(skillsFolder);
    const read = await Promise.all(
      folders.map((folder) => this.fileOf(join(skillsFolder, folder), folder)),
    );
    return read.filter((file) => file !== null);
  }

  public async folder({
    path,
    linksWithin,
    leavesOut,
  }: SkillFolderInput): Promise<SkillFolderRead> {
    try {
      const top = await realpath(path);
      const within = linksWithin === null ? null : await realpath(linksWithin);
      const allowed = within === null ? null : [top, within];
      const files: PlacedSkillFile[] = [];
      let size = 0;
      const visits: FolderVisit[] = [
        { at: top, shownAs: "", above: [], linked: false },
      ];
      for (let visit = visits.shift(); visit; visit = visits.shift()) {
        const { at, shownAs, above } = visit;
        for (const name of (await readdir(at)).toSorted()) {
          const real = await this.followed(visit, { name, allowed });
          if (real === null) {
            continue;
          }
          const shown = shownAs === "" ? name : `${shownAs}/${name}`;
          const source = shownFrom(within ?? top, real);
          const linked = visit.linked || real !== join(at, name);
          const info = await stat(real);
          if (leavesOut?.(source, info.isDirectory() ? "folder" : "file")) {
            continue;
          }
          if (info.isDirectory()) {
            visits.push({
              at: real,
              shownAs: shown,
              above: [...above, at],
              linked,
            });
          } else if (info.isFile()) {
            size += info.size;
            if (
              size > SKILL_FOLDER_MAX_BYTES ||
              files.length === SKILL_FOLDER_MAX_FILES
            ) {
              return { kind: "too-big" };
            }
            files.push({
              path: shown,
              source,
              linked,
              bytes: new Uint8Array(await readFile(real)),
              executable: Math.floor(info.mode / OWNER_RUNS) % 2 === 1,
            });
          }
        }
      }
      return { kind: "files", files };
    } catch (error) {
      this.warn("skill folder unreadable", { path, error });
      return { kind: "unreadable" };
    }
  }

  public async sourceOf({
    root,
    path,
  }: SkillPathInput): Promise<string | null> {
    try {
      const [within, real] = await Promise.all([
        realpath(root),
        realpath(join(root, path)),
      ]);
      return isInside(within, real) ? shownFrom(within, real) : null;
    } catch {
      return null;
    }
  }

  public async mayHoldFile({ root, path }: SkillPathInput): Promise<boolean> {
    try {
      const [within, real] = await Promise.all([
        realpath(root),
        realpath(join(root, path)),
      ]);
      return (
        sameName(shownFrom(within, real), path) && (await stat(real)).isFile()
      );
    } catch (error) {
      return !isNotThere(error);
    }
  }

  private async followed(
    { at, above }: FolderVisit,
    { name, allowed }: { name: string; allowed: readonly string[] | null },
  ): Promise<string | null> {
    const real = isLeftOut(name) ? null : await this.realOf(at, name);
    return real === null ||
      real === at ||
      above.includes(real) ||
      allowed?.some((folder) => isInside(folder, real)) === false
      ? null
      : real;
  }

  private async realOf(at: string, name: string): Promise<string | null> {
    try {
      return await realpath(join(at, name));
    } catch (error) {
      if (isNotThere(error)) {
        return null;
      }
      throw error;
    }
  }

  private async entriesOf(skillsFolder: string): Promise<string[]> {
    try {
      return await readdir(skillsFolder);
    } catch (error) {
      if (!isNotThere(error)) {
        this.warn("skills folder unreadable", { path: skillsFolder, error });
      }
      return [];
    }
  }

  private async fileOf(
    path: string,
    folder: string,
  ): Promise<SkillFile | null> {
    try {
      return { folder, text: await readStart(join(path, SKILL_FILE)) };
    } catch (error) {
      if (!isNotThere(error)) {
        this.warn("skill file unreadable", { path, error });
      }
      return null;
    }
  }

  private warn(
    message: string,
    { path, error }: { path: string; error: unknown },
  ): void {
    this.logger.warn(message, {
      path,
      code: codeOf(error),
    });
  }
}
