import { createHash } from "node:crypto";

import { Injectable } from "@nestjs/common";
import { sameContent } from "@repo/core/libs/fs/same-content";
import type {
  PlacedSkillFile,
  SkillDifferences,
  SkillFolderFile,
  SkillFolderRead,
} from "@repo/core/modules/skill/domain/skill/skill-version.types";

export const SKILL_FOLDER_MAX_BYTES = 64 * 1024 * 1024;
export const SKILL_FOLDER_MAX_FILES = 5000;

const LEFT_OUT = new Set([".git", ".DS_Store"]);

function byPath(a: SkillFolderFile, b: SkillFolderFile): number {
  if (a.path === b.path) {
    return 0;
  }
  return a.path < b.path ? -1 : 1;
}

export function isLeftOut(name: string): boolean {
  return LEFT_OUT.has(name);
}

@Injectable()
export class SkillVersionDomainService {
  public digestOf(files: readonly SkillFolderFile[]): string {
    const hash = createHash("sha256");
    for (const { path, bytes, executable } of files.toSorted(byPath)) {
      hash.update(`${JSON.stringify([path, executable, bytes.byteLength])}\n`);
      hash.update(bytes);
    }
    return hash.digest("hex");
  }

  public differencesBetween(
    base: readonly PlacedSkillFile[],
    workingTree: readonly PlacedSkillFile[],
  ): SkillDifferences {
    const before = new Map(base.map((file) => [file.source, file]));
    const after = new Map(workingTree.map((file) => [file.source, file]));
    return {
      added: [...after.values()].filter(({ source }) => !before.has(source)),
      gone: [...before.keys()].filter((source) => !after.has(source)),
      edited: [...before.values()]
        .filter((was) => {
          const is = after.get(was.source);
          return (
            is !== undefined &&
            (is.executable !== was.executable ||
              !sameContent(was.bytes, is.bytes))
          );
        })
        .map(({ source }) => source),
    };
  }

  public bounded(files: readonly PlacedSkillFile[]): SkillFolderRead {
    const kept = files.filter(
      ({ path }) => !path.split("/").some((name) => isLeftOut(name)),
    );
    const size = kept.reduce((sum, { bytes }) => sum + bytes.byteLength, 0);
    return kept.length > SKILL_FOLDER_MAX_FILES || size > SKILL_FOLDER_MAX_BYTES
      ? { kind: "too-big" }
      : { kind: "files", files: kept };
  }
}
