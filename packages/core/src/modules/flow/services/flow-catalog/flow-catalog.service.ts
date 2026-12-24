import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type {
  Flow,
  FlowLevel,
  FlowOrigin,
  FlowRef,
  FlowLaunchFrom,
  FlowSource,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { CheckedOutLocalFlow } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { FlowGroupResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { FlowCommitService } from "@repo/core/modules/flow/services/flow-commit/flow-commit.service";
import { FlowDetailService } from "@repo/core/modules/flow/services/flow-detail/flow-detail.service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import {
  FlowFolderReadService,
  type FlowsRead,
  flowDirOf,
} from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import { FlowFolderWatchService } from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
import { FlowLocalChangesService } from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";
import {
  FlowPlaceService,
  type Place,
} from "@repo/core/modules/flow/services/flow-place/flow-place.service";
import type { McpDeclarations } from "@repo/core/modules/mcp-server/mcp-server.service";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { RepoAddedEvent } from "@repo/core/modules/repo/domain/repo/repo-added.event";
import { RepoBaseMovedEvent } from "@repo/core/modules/repo/domain/repo/repo-base-moved.event";
import { RepoDisconnectedEvent } from "@repo/core/modules/repo/domain/repo/repo-disconnected.event";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";
import type { Skill } from "@repo/core/modules/skill/skill.service";

interface Found {
  place: Place;
  flow: Flow;
}

export interface FoundRead extends Found {
  base: RepoBase | null;
  locals: ReadonlyMap<string, CheckedOutLocalFlow>;
}

function sourceOf({
  place,
  flow,
  base,
}: Pick<FoundRead, "place" | "flow" | "base">): FlowSource | null {
  if (place.level !== "project") {
    return null;
  }
  return base === null || flow.draft
    ? { kind: "working-tree" }
    : { kind: "base", ref: base.ref, commit: base.commit };
}

export interface LaunchableFlows {
  flows: Flow[];
  origins: ReadonlyMap<string, FlowOrigin>;
  locals: ReadonlyMap<string, CheckedOutLocalFlow>;
}

export interface LocalFlowAt {
  root: string;
  base: RepoBase;
  local: CheckedOutLocalFlow;
  draft: boolean;
}

interface PlaceRead {
  place: Place;
  read: FlowsRead;
}

export interface WatchCatalogOptions {
  signal?: AbortSignal | undefined;
}

@Injectable()
@EventsHandler(RepoAddedEvent, RepoBaseMovedEvent, RepoDisconnectedEvent)
export class FlowCatalogService implements IEventHandler<
  RepoAddedEvent | RepoBaseMovedEvent | RepoDisconnectedEvent
> {
  private changes = 0;
  private wake = Promise.withResolvers<void>();
  private readers = 0;

  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly reader: FlowFolderReadService,
    private readonly repos: RepoService,
    private readonly placesService: FlowPlaceService,
    private readonly resolution: FlowResolutionDomainService,
    private readonly plugins: OrganisationPluginService,
    private readonly folders: FlowFolderWatchService,
    private readonly details: FlowDetailService,
    private readonly localChanges: FlowLocalChangesService,
    private readonly entries: FlowEntryService,
    private readonly subFlows: SubFlowDomainService,
    private readonly commits: FlowCommitService,
  ) {
    this.folders.onChanged(() => {
      this.changed();
    });
    this.plugins.onUpdated(() => {
      this.changed();
    });
  }

  public handle(): void {
    this.changed();
  }

  public async groups(
    newIds: ReadonlySet<string>,
  ): Promise<FlowGroupResponseDto[]> {
    const reads = await this.readAll();
    const groups = reads.map(({ place, read }) => ({
      kind: place.level,
      repoPath: place.repoPath,
      label: place.label,
      path: place.heading,
      flows: this.entries.entriesOf(
        {
          ...read,
          flows: this.checked(read.flows, this.offeredAmong(place, reads)),
        },
        newIds,
      ),
    }));
    return groups.filter(
      ({ kind, flows }) => kind === "project" || flows.length > 0,
    );
  }

  public async every(): Promise<Flow[]> {
    return (await this.readAll()).flatMap(({ read }) => read.flows);
  }

  public async launchable(
    repoId: string,
    from: FlowLaunchFrom,
  ): Promise<LaunchableFlows> {
    const places = await this.placesService.ofRepos([
      await this.repos.get(repoId),
    ]);
    const read = await Promise.all(
      places.map(async (place) => {
        const { flows, base, locals } = await this.read(place);
        return {
          place,
          base,
          locals,
          flows:
            from === "local"
              ? flows.map((flow) => locals.get(flow.ref.name)?.flow ?? flow)
              : flows,
        };
      }),
    );
    return {
      flows: this.checked(
        this.resolution.offered(read.map(({ flows }) => flows)),
      ),
      origins: new Map(
        await Promise.all(
          read.flatMap(({ place, flows, base }) =>
            flows.map(async (flow): Promise<[string, FlowOrigin]> => [
              this.entries.idOf(flow.ref),
              {
                source: sourceOf({ place, flow, base }),
                dir: flowDirOf(place),
                servers: await this.reader.serversOf({ ...place, flow }),
                skills: (await this.reader.skillsOf({ ...place, flow })).map(
                  (skill) => skill.name,
                ),
              },
            ]),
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
    };
  }

  public idOf(ref: FlowRef): string {
    return this.entries.idOf(ref);
  }

  public async localOf(id: string): Promise<LocalFlowAt | null> {
    const found = await this.find(id);
    if (found === null) {
      return null;
    }
    const { place, base, locals, flow } = found;
    const local = locals.get(flow.ref.name) ?? null;
    return local === null || base === null || place.repoPath === null
      ? null
      : { root: place.repoPath, base, local, draft: flow.draft };
  }

  public async placeOf(
    repoId: string | null,
    level: FlowLevel,
  ): Promise<Place | null> {
    const places = await this.placesService.ofRepos(
      repoId === null ? [] : [await this.repos.get(repoId)],
    );
    return places.find((candidate) => candidate.level === level) ?? null;
  }

  public async get(
    id: string,
  ): Promise<Omit<FlowDetailResponseDto, "isNew"> | null> {
    const found = await this.find(id);
    if (found === null) {
      return null;
    }
    const local = await this.localOf(id);
    const [offered, deletable] = await Promise.all([
      this.offeredBeside(found.place),
      this.commits.deletableIn({
        place: found.place,
        flows: [found.flow],
        base: found.base,
      }),
    ]);
    return {
      ...this.detailOf({
        ...found,
        flow: this.checked([found.flow], offered)[0] ?? found.flow,
        file: found.flow.file,
        skills: await this.reader.skillsOf({
          ...found.place,
          flow: found.flow,
        }),
        servers: await this.reader.serversOf({
          ...found.place,
          flow: found.flow,
        }),
      }),
      deletable: deletable.has(found.flow.ref.name),
      localChanges:
        local === null
          ? null
          : {
              ...(await this.localChanges.filesOf({
                root: local.root,
                base: local.base,
                files: local.local.files,
              })),
              ...this.entries.localCheckOf(local.local.flow),
            },
    };
  }

  public async workingTreeFlowOf(
    id: string,
  ): Promise<{ flow: Flow; shown: string } | null> {
    const found = await this.find(id);
    if (found === null) {
      return null;
    }
    const { place, locals } = found;
    const flow = locals.get(found.flow.ref.name)?.flow ?? found.flow;
    const [checked = flow] = this.checked(
      [flow],
      await this.offeredBeside(place),
    );
    return { flow: checked, shown: `${place.shown}${flow.file}` };
  }

  public async fileOf(id: string): Promise<string | null> {
    const found = await this.find(id);
    return found === null ? null : join(found.place.folder, found.flow.file);
  }

  public async *watch({
    signal,
  }: WatchCatalogOptions): AsyncGenerator<Record<string, never>> {
    const left = leftOf(signal);
    let shown = this.changes;
    this.readers += 1;
    try {
      for (;;) {
        void this.followFolders();
        if (signal?.aborted === true) {
          return;
        }
        const woken = this.wake.promise;
        if (this.changes > shown) {
          shown = this.changes;
          yield {};
        }
        await Promise.race([woken, left]);
      }
    } finally {
      this.readers -= 1;
      void this.followFolders();
    }
  }

  private followFolders(): Promise<void> {
    return this.folders.follow(async () => {
      if (this.readers === 0) {
        return [];
      }
      const targets = (await this.placesService.all()).flatMap((place) =>
        this.placesService.watchTargetsOf(place),
      );
      return this.readers === 0 ? [] : targets;
    });
  }

  private detailOf({
    skills,
    servers,
    file,
    ...found
  }: FoundRead & {
    skills: Skill[];
    servers: McpDeclarations;
    file: string;
  }): Omit<FlowDetailResponseDto, "localChanges" | "deletable" | "isNew"> {
    const { place, flow } = found;
    const known = new Set(skills.map((skill) => skill.name));
    const descriptions = new Map(
      skills.map((skill) => [skill.name, skill.description]),
    );
    const {
      chain: _chain,
      extension: _extension,
      inputCount: _inputCount,
      ...summary
    } = this.entries.entryOf(
      flow,
      this.entries.localCopyOf(flow, found.locals.get(flow.ref.name) ?? null),
    );
    const definition = flow.definition;
    const steps = this.details.stepsOf({
      steps: definition?.steps ?? [],
      descriptions,
      problemOf: (step, index) =>
        flow.problem?.step === index
          ? flow.problem.reason
          : this.resolution.stepProblem({
              step,
              index,
              skills: known,
              level: place.level,
              servers,
            }),
    });
    return {
      ...summary,
      source: sourceOf(found),
      label: place.plugin?.repository ?? place.label,
      path: `${place.shown}${file}`,
      defaults: {
        model: definition?.model ?? null,
        effort: definition?.effort ?? null,
        permissions: definition?.permissions ?? null,
      },
      inputs: this.details.inputsOf(
        definition?.inputs ?? [],
        definition?.steps ?? [],
      ),
      steps,
      problemDetail: this.entries.problemDetailOf(flow),
    };
  }

  private checked(flows: Flow[], offered: readonly Flow[] = flows): Flow[] {
    return flows.map((flow) =>
      flow.problem === null
        ? { ...flow, problem: this.subFlows.problemOf({ flow, offered }) }
        : flow,
    );
  }

  private async offeredBeside(place: Place): Promise<Flow[]> {
    return this.offeredAmong(
      place,
      await this.readEach(await this.placesBeside(place)),
    );
  }

  private async placesBeside({
    repoPath,
  }: Pick<Place, "repoPath">): Promise<Place[]> {
    if (repoPath === null) {
      return this.placesService.all();
    }
    const repo = await this.repos.atRoot(repoPath);
    return this.placesService.ofRepos(repo === null ? [] : [repo]);
  }

  private offeredAmong(place: Place, reads: readonly PlaceRead[]): Flow[] {
    return this.resolution.offered(
      reads
        .filter(
          (candidate) =>
            place.repoPath === null ||
            candidate.place.repoPath === null ||
            candidate.place.repoPath === place.repoPath,
        )
        .map(({ read }) => read.flows),
    );
  }

  private async readAll(): Promise<PlaceRead[]> {
    return this.readEach(await this.placesService.all());
  }

  private readEach(places: readonly Place[]): Promise<PlaceRead[]> {
    return Promise.all(
      places.map(async (place) => ({
        place,
        read: await this.read(place),
      })),
    );
  }

  public async find(id: string): Promise<FoundRead | null> {
    const ref = this.entries.refOf(id);
    if (ref === null) {
      return null;
    }
    const places = await this.placesBeside(ref);
    const place = places.find(
      (candidate) =>
        candidate.level === ref.level && candidate.repoPath === ref.repoPath,
    );
    if (place === undefined) {
      return null;
    }
    const { flows, base, locals } = await this.read(place);
    const flow = flows.find((candidate) => candidate.ref.name === ref.name);
    return flow === undefined ? null : { place, flow, base, locals };
  }

  public read(place: Place): Promise<FlowsRead> {
    return this.reader.read({
      ...place,
      namespace: place.plugin?.namespace ?? null,
    });
  }

  private changed(): void {
    this.changes += 1;
    const woken = this.wake;
    this.wake = Promise.withResolvers<void>();
    woken.resolve();
  }
}
