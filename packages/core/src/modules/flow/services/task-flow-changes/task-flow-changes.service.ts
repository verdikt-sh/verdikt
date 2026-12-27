import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FLOWS_FOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { Flow } from "@repo/core/modules/flow/domain/flow/flow.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { isNamedBy } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { FlowFolderReadService } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import type { Place } from "@repo/core/modules/flow/services/flow-place/flow-place.service";
import {
  type McpServer,
  McpServerService,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import type { RepoView } from "@repo/core/modules/repo/repo.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

export interface TaskPlace {
  repo: RepoView;
  startRef: string | null;
  worktree: string;
}

export interface TaskChanges {
  flows: ReadonlySet<string>;
  deleted: ReadonlySet<string>;
  skills: ReadonlySet<string>;
  servers: McpServer[];
  goneServers: ReadonlySet<string>;
  tools: ReadonlySet<string>;
}

@Injectable()
export class TaskFlowChangesService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly reader: FlowFolderReadService,
    private readonly copies: LocalCopyDomainService,
    private readonly skills: SkillService,
    private readonly mcp: McpServerService,
    private readonly tools: ToolService,
  ) {}

  public async changesIn(
    { repo: { root }, worktree }: TaskPlace,
    { start, here }: { start: string; here: readonly Place[] },
  ): Promise<TaskChanges> {
    const place = here.find(({ level }) => level === "project");
    const at = { root, commit: start };
    const [
      before,
      after,
      skillsBefore,
      serversBefore,
      serversAfter,
      toolsBefore,
      toolsAfter,
    ] = await Promise.all([
      this.reader.filesAt(at),
      this.disk.files(join(worktree, FLOWS_FOLDER)),
      this.skills.projectAt(at),
      this.mcp.projectAt(at),
      this.mcp.projectAt({ root: worktree, commit: null, declaredIn: root }),
      this.tools.projectAt(at),
      this.tools.projectAt({ root: worktree, commit: null }),
    ]);
    if (before === null) {
      throw new Error("the flows a task started from could not be read");
    }
    const skills = await this.skills.changedIn({
      names: [...(place?.skills ?? []), ...skillsBefore].map(
        ({ name }) => name,
      ),
      root: worktree,
      commit: start,
    });
    const declared = new Set(serversAfter.servers.map(({ name }) => name));
    const inWorktree = new Set(after.map(({ name }) => name));
    return {
      flows: this.copies.changedNamesOf({
        base: before,
        workingTree: after,
        changedScripts: new Map(),
        changedSkills: new Map(),
        tools: [],
        level: "project",
      }),
      deleted: new Set(
        before.map(({ name }) => name).filter((name) => !inWorktree.has(name)),
      ),
      skills: new Set(skills.changes.keys()),
      servers: this.mcp.changedBetween(serversBefore, serversAfter),
      goneServers: new Set(
        serversBefore.servers
          .map(({ name }) => name)
          .filter((name) => !declared.has(name)),
      ),
      tools: this.tools.changedBetween(toolsBefore, toolsAfter),
    };
  }

  public runsAnyOf(
    { definition }: Flow,
    { skills, servers, goneServers, tools }: TaskChanges,
  ): boolean {
    const declared = new Set([
      ...goneServers,
      ...servers.map(({ name }) => name),
    ]);
    return (
      this.copies.skillsRunBy(definition).some((skill) => skills.has(skill)) ||
      (skills.size > 0 && this.copies.mayRunAnySkill(definition)) ||
      (definition?.steps ?? []).some(
        (step) =>
          (step.kind === "tool" && tools.has(step.tool)) ||
          (step.kind === "skill" &&
            (step.mcp.some((name) => declared.has(name)) ||
              step.tools.some((name) =>
                [...tools].some((tool) => isNamedBy({ name: tool }, name)),
              ))),
      )
    );
  }
}
