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

export type SkillSource = keyof SkillSources;

export interface SkillPlace {
  source: SkillSource;
  folder: string;
}

interface Placed extends SkillPlace {
  skill: Skill;
}

@Injectable()
export class SkillCatalogDomainService {
  public listed(sources: SkillSources): Skill[] {
    return [...this.byName(sources).values()]
      .map(({ skill }) => skill)
      .toSorted((a, b) => a.name.localeCompare(b.name, "en"));
  }

  public placeOf(sources: SkillSources, name: string): SkillPlace | null {
    const placed = this.byName(sources).get(name);
    return placed === undefined
      ? null
      : { source: placed.source, folder: placed.folder };
  }

  public projectFolders(project: readonly SkillFile[]): Map<string, string> {
    const placed = this.byName({ project, personal: [], organisation: null });
    return new Map([...placed].map(([name, { folder }]) => [name, folder]));
  }

  private byName({
    project,
    personal,
    organisation,
  }: SkillSources): Map<string, Placed> {
    const byName = new Map<string, Placed>();
    const place = (source: SkillSource, files: readonly SkillFile[]): void => {
      for (const file of this.byFolder(files)) {
        const skill = this.skillOf(file);
        if (skill !== null) {
          const name =
            source === "organisation" && organisation !== null
              ? `${organisation.namespace}:${skill.name}`
              : skill.name;
          byName.set(name, {
            skill: { ...skill, name },
            source,
            folder: file.folder,
          });
        }
      }
    };
    place("project", project);
    place("personal", personal);
    place("organisation", organisation?.files ?? []);
    return byName;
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
