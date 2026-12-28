import { dirname, isAbsolute, relative } from "node:path";

import { Injectable } from "@nestjs/common";
import {
  type AgentSkill,
  AgentSkillsUnreadException,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  RepoService,
  type StartRefAsk,
} from "@repo/core/modules/repo/repo.service";
import { SkillCatalogDomainService } from "@repo/core/modules/skill/domain/services/skill-catalog/skill-catalog.domain-service";
import type {
  OfferedSkills,
  SkillFolders,
} from "@repo/core/modules/skill/domain/skill/skill.types";
import { SkillFilesService } from "@repo/core/modules/skill/services/skill-files/skill-files.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export type AgentSkillReading = (
  folder: string,
) => Promise<readonly AgentSkill[] | null>;

export interface AgentSkillAsk {
  root: string;
  start: StartRefAsk;
}

interface HeldSkill {
  skill: AgentSkill;
  folder: string;
  path: string;
}

@Injectable()
export class AgentSkillService {
  public constructor(
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly catalog: SkillCatalogDomainService,
    private readonly files: SkillFilesService,
  ) {}

  public async offered(
    read: AgentSkillReading,
    { root, start }: AgentSkillAsk,
  ): Promise<OfferedSkills> {
    const place =
      start.taskId === null
        ? null
        : await this.worktrees.repoPlaceOf(start.taskId);
    const at = place?.path ?? root;
    const skills = await read(at);
    if (skills === null) {
      throw new AgentSkillsUnreadException("the agent gave no list of skills");
    }
    const left =
      place === null
        ? await this.leftOut({ root, ref: start.startRef }, skills)
        : new Set<AgentSkill>();
    const kept = skills.filter((skill) => !left.has(skill));
    const offered = this.catalog.offered(kept);
    const names = new Set(offered.map(({ name }) => name));
    return {
      skills: offered,
      outranked: [],
      folders: this.foldersOf(
        at,
        kept.filter(({ name }) => names.has(name)),
      ),
    };
  }

  private foldersOf(root: string, skills: readonly AgentSkill[]): SkillFolders {
    const project = skills.flatMap(
      (skill) => this.heldIn(root, skill)?.folder ?? [],
    );
    const personal = skills.flatMap(({ level, file }) =>
      level === "personal" && file !== null
        ? [this.files.personalPlace(dirname(dirname(file)))]
        : [],
    );
    return {
      project: [...new Set(project)].toSorted(),
      personal: [...new Set(personal)].toSorted(),
    };
  }

  private async leftOut(
    at: { root: string; ref: string | null },
    skills: readonly AgentSkill[],
  ): Promise<ReadonlySet<AgentSkill>> {
    const held = skills.flatMap((skill) => this.heldIn(at.root, skill) ?? []);
    const start = held.length === 0 ? null : await this.repos.startAt(at);
    if (start === null) {
      return new Set();
    }
    const byFolder = Map.groupBy(held, ({ folder }) => folder);
    const left = await Promise.all(
      [...byFolder].map(async ([folder, inside]) => {
        const paths = new Set(inside.map(({ path }) => path));
        const files = await this.repos.baseFiles({
          root: at.root,
          commit: start.commit,
          folder,
          keep: (path) => paths.has(path),
          maxBytes: 0,
        });
        const there = new Set(files?.map(({ path }) => path) ?? paths);
        return inside.filter(({ path }) => !there.has(path));
      }),
    );
    return new Set(left.flat().map(({ skill }) => skill));
  }

  private heldIn(root: string, skill: AgentSkill): HeldSkill | null {
    if (skill.level !== "project" || skill.file === null) {
      return null;
    }
    const file = relative(root, skill.file);
    const folder = dirname(dirname(file));
    return file.startsWith("..") || isAbsolute(file) || folder === "."
      ? null
      : { skill, folder, path: file.slice(folder.length + 1) };
  }
}
