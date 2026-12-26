import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type { FlowOrigin } from "@repo/core/modules/flow/domain/flow/flow-origin.types";
import { FLOWS_FOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowLaunchFrom,
  FlowRepoSource,
  FlowSource,
  FlowTaskRead,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { CheckedOutLocalFlow } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { SkillStepDomainService } from "@repo/core/modules/flow/domain/services/skill-step/skill-step.domain-service";
import { flowSourceOf } from "@repo/core/modules/flow/services/flow-detail-view/flow-detail-view.service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import {
  flowDirOf,
  FlowFolderReadService,
  type FlowsRead,
} from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import {
  FlowPlaceService,
  type Place,
  type RepoReading,
} from "@repo/core/modules/flow/services/flow-place/flow-place.service";
import { FlowReadinessService } from "@repo/core/modules/flow/services/flow-readiness/flow-readiness.service";
import {
  type McpServer,
  McpServerService,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import {
  RepoService,
  type RepoView,
  type StartRefAsk,
} from "@repo/core/modules/repo/repo.service";
import {
  SkillService,
  type SkillShelf,
} from "@repo/core/modules/skill/skill.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export interface LaunchableInput extends StartRefAsk {
  repoId: string;
  from: FlowLaunchFrom | FlowTaskRead;
}

export interface LaunchableFlows {
  startRef: string | null;
  flows: Flow[];
  origins: ReadonlyMap<string, FlowOrigin>;
  locals: ReadonlyMap<string, CheckedOutLocalFlow>;
  deleted: ReadonlySet<string>;
}

interface ReadPlace extends FlowsRead {
  place: Place;
}

interface TaskPlace {
  repo: RepoView;
  startRef: string | null;
  worktree: string;
}

interface LaunchedAt {
  source: FlowRepoSource;
  reading: RepoReading;
  start: string;
}

interface TaskChanges {
  flows: ReadonlySet<string>;
  deleted: ReadonlySet<string>;
  skills: ReadonlySet<string>;
  servers: McpServer[];
  goneServers: ReadonlySet<string>;
}

interface OverlaidInput {
  origin: FlowOrigin;
  task: TaskPlace;
  before: LaunchedAt;
  changes: TaskChanges;
}

@Injectable()
export class LaunchableFlowsService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly reader: FlowFolderReadService,
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
    private readonly places: FlowPlaceService,
    private readonly resolution: FlowResolutionDomainService,
    private readonly copies: LocalCopyDomainService,
    private readonly entries: FlowEntryService,
    private readonly readiness: FlowReadinessService,
    private readonly skills: SkillService,
    private readonly mcp: McpServerService,
    private readonly skillSteps: SkillStepDomainService,
  ) {}

  public async of({
    repoId,
    from,
    ...start
  }: LaunchableInput): Promise<LaunchableFlows> {
    const repo = await this.repos.get(repoId);
    const startRef = await this.repos.startRefOf(repo, start);
    if (typeof from !== "string") {
      const place =
        start.taskId === null
          ? null
          : await this.worktrees.repoPlaceOf(start.taskId);
      if (place === null) {
        throw new ArgumentInvalidException("the task has no worktree ready", {
          metadata: start,
        });
      }
      return this.inTask({ repo, startRef, worktree: place.path }, from);
    }
    const read = await this.readEach(
      await this.places.startingAt([{ repo, startRef }]),
    );
    return this.listed(
      startRef,
      from === "local" ? this.withLocals(read) : read,
    );
  }

  private withLocals(read: readonly ReadPlace[]): ReadPlace[] {
    return read.map((one) => ({
      ...one,
      flows: one.flows.map(
        (flow) => one.locals.get(flow.ref.name)?.flow ?? flow,
      ),
    }));
  }

  private async inTask(
    task: TaskPlace,
    { launched }: FlowTaskRead,
  ): Promise<LaunchableFlows> {
    const before = await this.launchedAt(task, launched);
    const here = await this.places.reading(task.repo, {
      kind: "folder",
      root: task.worktree,
    });
    if (before === null) {
      const listed = await this.listed(
        task.startRef,
        await this.readEach(here),
      );
      return this.withSources(listed, () => this.sourceIn(task, null));
    }
    const [changes, there] = await Promise.all([
      this.changesIn(task, { start: before.start, here }),
      this.places.reading(task.repo, before.reading),
    ]);
    const [asRun, inWorktree] = await Promise.all([
      this.readEach(there),
      this.readEach(this.completed(here, there)),
    ]);
    const asLaunched =
      before.source.kind === "working-tree" ? this.withLocals(asRun) : asRun;
    const [ofRun, ofTask] = await Promise.all([
      this.listed(task.startRef, asLaunched),
      this.listed(task.startRef, inWorktree),
    ]);
    const isOfTask = (flow: Flow): boolean => this.isIn(changes.flows, flow);
    const taken = [
      ...asLaunched
        .flatMap(({ flows }) => flows)
        .filter((flow) => !isOfTask(flow) && !this.isIn(changes.deleted, flow)),
      ...inWorktree.flatMap(({ flows }) => flows).filter(isOfTask),
    ].flatMap((flow): { flow: Flow; origin: FlowOrigin }[] => {
      const listed = isOfTask(flow) ? ofTask : ofRun;
      const found = listed.origins.get(this.entries.idOf(flow.ref)) ?? null;
      if (found === null) {
        return [];
      }
      const origin = this.overlaid(flow, {
        origin: found,
        task,
        before,
        changes,
      });
      return [{ flow: this.withServers(flow, origin), origin }];
    });
    return {
      ...ofRun,
      flows: this.readiness.checked(
        this.resolution.offered(
          (["project", "personal"] as const).map((level) =>
            taken
              .map(({ flow }) => flow)
              .filter(({ ref }) => ref.level === level),
          ),
        ),
      ),
      origins: new Map(
        taken.map(({ flow, origin }) => [this.entries.idOf(flow.ref), origin]),
      ),
    };
  }

  private withServers(flow: Flow, { servers }: FlowOrigin): Flow {
    return {
      ...flow,
      problem:
        flow.problem ??
        this.skillSteps.undeclaredServerIn(flow.definition, servers),
    };
  }

  private async launchedAt(
    { repo, startRef, worktree }: TaskPlace,
    launched: FlowSource | null,
  ): Promise<LaunchedAt | null> {
    const source = launched?.kind === "worktree" ? launched.launched : launched;
    if (
      source === null ||
      (source.kind === "working-tree" && worktree === repo.root)
    ) {
      return null;
    }
    const { root } = repo;
    const start = await this.repos.startOf({ root, worktree, startRef });
    if (start === null) {
      return null;
    }
    if (source.kind === "working-tree") {
      const base = await this.repos.startAt({ root, ref: startRef });
      return {
        source,
        start,
        reading:
          base === null
            ? { kind: "folder", root }
            : { kind: "local", base: { ...base, commit: start } },
      };
    }
    const { ref, commit } = source;
    return (await this.repos.isBehind({ root, from: start, to: commit }))
      ? {
          source,
          start,
          reading: { kind: "commit", base: { ref, commit, refFile: "" } },
        }
      : null;
  }

  private async changesIn(
    { repo: { root }, worktree }: TaskPlace,
    { start, here }: { start: string; here: readonly Place[] },
  ): Promise<TaskChanges> {
    const place = here.find(({ level }) => level === "project");
    const at = { root, commit: start };
    const [before, after, skillsBefore, serversBefore, serversAfter] =
      await Promise.all([
        this.reader.filesAt(at),
        this.disk.files(join(worktree, FLOWS_FOLDER)),
        this.skills.projectAt(at),
        this.mcp.projectAt(at),
        this.mcp.projectAt({ root: worktree, commit: null, declaredIn: root }),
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
    };
  }

  private completed(
    places: readonly Place[],
    others: readonly Place[],
  ): Place[] {
    return places.map((place, at) => {
      const other = others[at];
      return other === undefined
        ? place
        : {
            ...place,
            skills: this.skills.unique([...place.skills, ...other.skills]),
            servers: this.mcp.merged([place.servers, other.servers]),
          };
    });
  }

  private overlaid(
    flow: Flow,
    { origin, task, before, changes }: OverlaidInput,
  ): FlowOrigin {
    const readsTask =
      before.source.kind === "base" ||
      this.isIn(changes.flows, flow) ||
      this.runsAnyOf(flow, changes);
    return {
      ...origin,
      source:
        origin.source === null || !readsTask
          ? origin.source
          : this.sourceIn(task, before.source),
      servers: this.mcp.merged([
        {
          ...origin.servers,
          servers: origin.servers.servers.filter(
            (server) =>
              server.origin !== "project" ||
              !changes.goneServers.has(server.name),
          ),
        },
        { servers: changes.servers, problem: null },
      ]),
      skills: [...new Set([...origin.skills, ...changes.skills])],
      shelves: this.shelvesOver(origin, { task, changes }),
    };
  }

  private isIn(names: ReadonlySet<string>, flow: Flow): boolean {
    return (
      flow.ref.level === "project" && names.has(this.copies.fileNameOf(flow))
    );
  }

  private runsAnyOf(
    { definition }: Flow,
    { skills, servers, goneServers }: TaskChanges,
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
          step.kind === "skill" && step.mcp.some((name) => declared.has(name)),
      )
    );
  }

  private shelvesOver(
    { shelves, skills }: FlowOrigin,
    { task, changes }: Pick<OverlaidInput, "task" | "changes">,
  ): SkillShelf[] {
    const inWorktree: SkillShelf = {
      level: "project",
      root: task.worktree,
      commit: null,
      only: null,
    };
    const untouched = new Set(
      skills.filter((name) => !changes.skills.has(name)),
    );
    return [
      ...shelves.filter(({ level }) => level === "personal"),
      { ...inWorktree, only: changes.skills },
      ...shelves
        .filter((shelf) => shelf.level === "project")
        .map((shelf) => ({ ...shelf, only: untouched })),
      inWorktree,
    ];
  }

  private sourceIn(
    { repo, worktree }: TaskPlace,
    launched: FlowRepoSource | null,
  ): FlowSource {
    return worktree === repo.root && launched === null
      ? { kind: "working-tree" }
      : { kind: "worktree", launched };
  }

  private withSources(
    listed: LaunchableFlows,
    sourceOf: () => FlowSource,
  ): LaunchableFlows {
    return {
      ...listed,
      origins: new Map(
        [...listed.origins].map(([id, origin]) => [
          id,
          origin.source === null ? origin : { ...origin, source: sourceOf() },
        ]),
      ),
    };
  }

  private readEach(places: readonly Place[]): Promise<ReadPlace[]> {
    return Promise.all(
      places.map(async (place) => ({
        ...(await this.reader.read(place)),
        place,
      })),
    );
  }

  private async listed(
    startRef: string | null,
    read: readonly ReadPlace[],
  ): Promise<LaunchableFlows> {
    return {
      startRef,
      flows: this.readiness.checked(
        this.resolution.offered(read.map(({ flows }) => flows)),
      ),
      origins: new Map(
        await Promise.all(
          read.flatMap(({ place, flows, base }) =>
            flows.map(async (flow): Promise<[string, FlowOrigin]> => {
              const source = flowSourceOf({ place, flow, base });
              const skills = await this.reader.skillsOf({ ...place, flow });
              return [
                this.entries.idOf(flow.ref),
                {
                  source,
                  dir: flowDirOf(place),
                  commit: source?.kind === "base" ? source.commit : null,
                  servers: await this.reader.serversOf({ ...place, flow }),
                  skills: skills.map(({ name }) => name),
                  shelves: this.places.shelvesOf(place, {
                    draft: flow.draft,
                    repo:
                      read.find((one) => one.place.repoPath !== null)?.place ??
                      null,
                  }),
                },
              ];
            }),
          ),
        ),
      ),
      locals: new Map(
        read.flatMap(({ locals }) =>
          [...locals.values()].map((local) => [
            this.entries.idOf(local.flow.ref),
            local,
          ]),
        ),
      ),
      deleted: new Set(
        read.flatMap(({ place, deleted }) =>
          [...deleted].map((name) =>
            this.entries.idOf({
              level: place.level,
              repoPath: place.repoPath,
              name,
            }),
          ),
        ),
      ),
    };
  }
}
