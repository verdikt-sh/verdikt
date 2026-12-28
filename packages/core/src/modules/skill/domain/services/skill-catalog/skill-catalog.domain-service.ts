import { Injectable } from "@nestjs/common";
import {
  type Frontmatter,
  frontmatterOf,
} from "@repo/core/libs/frontmatter/frontmatter";
import type {
  ListedSkill,
  Skill,
  SkillFile,
  ListedSkillLevel,
} from "@repo/core/modules/skill/domain/skill/skill.types";

export type SkillSources = Readonly<
  Record<ListedSkillLevel, readonly SkillFile[]>
>;

const NAME_MAX = 64;
const DESCRIPTION_MAX = 1536;
const REFUSED_IN_A_NAME = /[\s\p{Cc}]/u;

const LISTED_FIRST: Readonly<Record<ListedSkillLevel, number>> = {
  project: 0,
  personal: 1,
};

export interface SkillPlace {
  source: ListedSkillLevel;
  folder: string;
}

interface Placed extends SkillPlace {
  skill: Skill;
}

@Injectable()
export class SkillCatalogDomainService {
  public listed(sources: SkillSources): ListedSkill[] {
    return [...this.byName(sources).values()]
      .toSorted(
        (a, b) =>
          LISTED_FIRST[a.source] - LISTED_FIRST[b.source] ||
          a.skill.name.localeCompare(b.skill.name, "en"),
      )
      .map(({ skill, source }) => ({ ...skill, level: source }));
  }

  public offered(skills: readonly ListedSkill[]): ListedSkill[] {
    return skills
      .filter(({ name }) => !REFUSED_IN_A_NAME.test(name))
      .map(({ name, description, level }) => ({
        name,
        description: this.cut(this.filled(description)),
        level,
      }))
      .toSorted(
        (a, b) =>
          LISTED_FIRST[a.level] - LISTED_FIRST[b.level] ||
          a.name.localeCompare(b.name, "en"),
      );
  }

  public outranked({ project, personal }: SkillSources): ListedSkill[] {
    const winning = this.byName({ project: [], personal });
    return this.listed({ project, personal: [] }).filter(({ name }) =>
      winning.has(name),
    );
  }

  public placeOf(sources: SkillSources, name: string): SkillPlace | null {
    const placed = this.byName(sources).get(name);
    return placed === undefined
      ? null
      : { source: placed.source, folder: placed.folder };
  }

  public projectFolders(project: readonly SkillFile[]): Map<string, string> {
    const placed = this.byName({ project, personal: [] });
    return new Map([...placed].map(([name, { folder }]) => [name, folder]));
  }

  private byName({ project, personal }: SkillSources): Map<string, Placed> {
    const byName = new Map<string, Placed>();
    const place = (
      source: ListedSkillLevel,
      files: readonly SkillFile[],
    ): void => {
      for (const file of this.byFolder(files)) {
        const skill = this.skillOf(file);
        if (skill !== null) {
          byName.set(skill.name, { skill, source, folder: file.folder });
        }
      }
    };
    place("project", project);
    place("personal", personal);
    return byName;
  }

  public namesOf(files: readonly SkillFile[]): string[] {
    return files
      .map(({ folder, text }) => this.nameOf(folder, frontmatterOf(text)))
      .filter((name) => name !== null);
  }

  private byFolder(files: readonly SkillFile[]): SkillFile[] {
    return files.toSorted((a, b) => {
      if (a.folder === b.folder) {
        return 0;
      }
      return a.folder < b.folder ? -1 : 1;
    });
  }

  private skillOf({ folder, text }: SkillFile): Skill | null {
    const frontmatter = frontmatterOf(text);
    const { fields, body } = frontmatter;
    const name = this.nameOf(folder, frontmatter);
    if (
      name === null ||
      fields.get("user-invocable")?.trim().toLowerCase() === "false"
    ) {
      return null;
    }
    const description =
      this.filled(fields.get("description") ?? null) ?? this.firstLineOf(body);
    return { name, description: this.cut(description) };
  }

  private nameOf(folder: string, { fields }: Frontmatter): string | null {
    const name = this.filled(fields.get("name") ?? null) ?? folder;
    return name.length > NAME_MAX || REFUSED_IN_A_NAME.test(name) ? null : name;
  }

  private cut(description: string | null): string | null {
    return description?.slice(0, DESCRIPTION_MAX) ?? null;
  }

  private filled(value: string | null): string | null {
    const trimmed = value?.trim() ?? "";
    return trimmed === "" ? null : trimmed;
  }

  private firstLineOf(body: string): string | null {
    const line = body
      .split(/\r?\n/u)
      .find((candidate) => candidate.trim() !== "");
    return line === undefined ? null : line.trim();
  }
}
