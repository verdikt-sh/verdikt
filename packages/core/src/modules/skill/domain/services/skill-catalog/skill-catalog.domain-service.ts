import { Injectable } from "@nestjs/common";
import { frontmatterOf } from "@repo/core/libs/frontmatter/frontmatter";
import type {
  Skill,
  SkillFile,
} from "@repo/core/modules/skill/domain/skill/skill.types";

export interface OrganisationSkillFiles {
  namespace: string;
  files: readonly SkillFile[];
}

export interface SkillSources {
  project: readonly SkillFile[];
  personal: readonly SkillFile[];
  organisation: OrganisationSkillFiles | null;
}

const NAME_MAX = 64;
const DESCRIPTION_MAX = 1536;
const REFUSED_IN_A_NAME = /[\s\p{Cc}]/u;

@Injectable()
export class SkillCatalogDomainService {
  public listed({ project, personal, organisation }: SkillSources): Skill[] {
    const byName = new Map<string, Skill>();
    for (const file of [
      ...this.byFolder(project),
      ...this.byFolder(personal),
    ]) {
      const skill = this.skillOf(file);
      if (skill !== null) {
        byName.set(skill.name, skill);
      }
    }
    for (const file of this.byFolder(organisation?.files ?? [])) {
      const skill = this.skillOf(file);
      if (skill !== null && organisation !== null) {
        const name = `${organisation.namespace}:${skill.name}`;
        byName.set(name, { ...skill, name });
      }
    }
    return [...byName.values()].toSorted((a, b) =>
      a.name.localeCompare(b.name, "en"),
    );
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
    const { fields, body } = frontmatterOf(text);
    const field = (key: string): string | null => fields.get(key) ?? null;
    if (field("user-invocable")?.trim().toLowerCase() === "false") {
      return null;
    }
    const name = this.filled(field("name")) ?? folder;
    if (name.length > NAME_MAX || REFUSED_IN_A_NAME.test(name)) {
      return null;
    }
    const description =
      this.filled(field("description")) ?? this.firstLineOf(body);
    return {
      name,
      description:
        description === null ? null : description.slice(0, DESCRIPTION_MAX),
    };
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
