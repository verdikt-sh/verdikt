import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type { FlowOrigin } from "@repo/core/modules/flow/domain/flow/flow-origin.types";
import type {
  Flow,
  FlowLevel,
  FlowRef,
  FlowLaunchFrom,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { CheckedOutLocalFlow } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import type { GetFlowProps } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { FlowGroupResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { FlowCommitService } from "@repo/core/modules/flow/services/flow-commit/flow-commit.service";
import {
  FlowDetailViewService,
  flowSourceOf,
} from "@repo/core/modules/flow/services/flow-detail-view/flow-detail-view.service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import {
  FlowFolderReadService,
  type FlowsRead,
  flowDirOf,
} from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import {
  FlowFolderWatchService,
  type FlowWatchTarget,
} from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
import { FlowLocalChangesService } from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";
import {
  FlowPlaceService,
  type Place,
} from "@repo/core/modules/flow/services/flow-place/flow-place.service";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { RepoAddedEvent } from "@repo/core/modules/repo/domain/repo/repo-added.event";
import { RepoBaseMovedEvent } from "@repo/core/modules/repo/domain/repo/repo-base-moved.event";
import { RepoDisconnectedEvent } from "@repo/core/modules/repo/domain/repo/repo-disconnected.event";
import { RepoStartBranchChosenEvent } from "@repo/core/modules/repo/domain/repo/repo-start-branch-chosen.event";
import {
  type RepoBase,
  RepoService,
  type StartRefAsk,
} from "@repo/core/modules/repo/repo.service";

interface Found {
  place: Place;
  flow: Flow;
}

export interface FoundRead extends Found {
  base: RepoBase | null;
  locals: ReadonlyMap<string, CheckedOutLocalFlow>;
  deleted: ReadonlySet<string>;
}

const AT_BASE: StartRefAsk = { startRef: null, taskId: null };

export interface LaunchableInput extends StartRefAsk {
  repoId: string;
  from: FlowLaunchFrom;
}

export interface LaunchableFlows {
  startRef: string | null;
  flows: Flow[];
  origins: ReadonlyMap<string, FlowOrigin>;
  locals: ReadonlyMap<string, CheckedOutLocalFlow>;
  deleted: ReadonlySet<string>;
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
@EventsHandler(
  RepoAddedEvent,
  RepoBaseMovedEvent,
  RepoDisconnectedEvent,
  RepoStartBranchChosenEvent,
)
export class FlowCatalogService implements IEventHandler<
  | RepoAddedEvent
  | RepoBaseMovedEvent
  | RepoDisconnectedEvent
  | RepoStartBranchChosenEvent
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
    private readonly view: FlowDetailViewService,
    private readonly localChanges: FlowLocalChangesService,
    private readonly entries: FlowEntryService,
    private readonly subFlows: SubFlowDomainService,
    private readonly copies: LocalCopyDomainService,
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

  public async groups(): Promise<FlowGroupResponseDto[]> {
    const reads = await this.readAll();
    const groups = await Promise.all(
      reads.map(async ({ place, read }) => ({
        ...(await this.placesService.groupWithoutFlowsOf(place)),
        flows: this.entries.entriesOf({
          ...read,
          flows: this.checked(read.flows, this.offeredAmong(place, reads)),
        }),
      })),
    );
    return groups.filter(
      ({ kind, flows }) => kind === "project" || flows.length > 0,
    );
  }

  public async every(): Promise<Flow[]> {
    return (await this.readAll()).flatMap(({ read }) => read.flows);
  }

  public async launchable({
    repoId,
    from,
    ...start
  }: LaunchableInput): Promise<LaunchableFlows> {
    const repo = await this.repos.get(repoId);
    const startRef = await this.repos.startRefOf(repo, start);
    const places = await this.placesService.startingAt([{ repo, startRef }]);
    const read = await Promise.all(
      places.map(async (place) => {
        const { flows, locals, ...rest } = await this.read(place);
        return {
          ...rest,
          place,
          locals,
          flows:
            from === "local"
              ? flows.map((flow) => locals.get(flow.ref.name)?.flow ?? flow)
              : flows,
        };
      }),
    );
    return {
      startRef,
      flows: this.checked(
        this.resolution.offered(read.map(({ flows }) => flows)),
      ),
      origins: new Map(
        await Promise.all(
          read.flatMap(({ place, flows, base }) =>
            flows.map(async (flow): Promise<[string, FlowOrigin]> => [
              this.entries.idOf(flow.ref),
              {
                source: flowSourceOf({ place, flow, base }),
                dir: flowDirOf(place),
                servers: await this.reader.serversOf({ ...place, flow }),
                skills: (await this.reader.skillsOf({ ...place, flow })).map(
                  (skill) => skill.name,
                ),
                shelves: this.placesService.shelvesOf(place, {
                  draft: flow.draft,
                  repo:
                    places.find((candidate) => candidate.repoPath !== null) ??
                    null,
                }),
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

  public idOf(ref: FlowRef): string {
    return this.entries.idOf(ref);
  }

  public async localOf(id: string): Promise<LocalFlowAt | null> {
    const found = await this.find(id);
    return found === null ? null : this.localIn(found);
  }

  private localIn({
    place,
    base,
    locals,
    flow,
  }: FoundRead): LocalFlowAt | null {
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

  public async get({
    id,
    from,
    ...start
  }: GetFlowProps): Promise<FlowDetailResponseDto | null> {
    const found = await this.find(id, start);
    if (found === null) {
      return null;
    }
    const local = this.localIn(found);
    const { place, flow, base } = found;
    const shown = from === "local" ? (local?.local.flow ?? flow) : flow;
    const [offered, deletable] = await Promise.all([
      this.offeredTo({ place, flow: shown }, start),
      this.commits.deletableIn({ place, flows: [flow], base }),
    ]);
    const checked = this.checked([shown], offered)[0] ?? shown;
    return {
      ...this.view.detailOf({
        ...found,
        flow: { ...checked, draft: flow.draft },
        file: shown.file,
        skills: await this.reader.skillsOf({ ...place, flow: shown }),
        servers: await this.reader.serversOf({ ...place, flow: shown }),
      }),
      deletable: deletable.has(flow.ref.name),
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
      const targets = await Promise.all(
        [
          ...(await this.placesService.all()),
          ...(await this.placesService.chosen()),
        ].map(async (place) => [
          ...(await this.placesService.watchTargetsOf(place)),
          ...(await this.scriptTargetsOf(place)),
        ]),
      );
      return this.readers === 0 ? [] : targets.flat();
    });
  }

  private async scriptTargetsOf(place: Place): Promise<FlowWatchTarget[]> {
    const { repoPath, level } = place;
    if (repoPath === null) {
      return [];
    }
    const { flows, locals, skillFolders } = await this.read(place);
    const paths = [...flows, ...[...locals.values()].map(({ flow }) => flow)]
      .flatMap(({ definition }) => this.copies.scriptsRunBy(definition, level))
      .map((path) => join(repoPath, path));
    return [
      ...[...Map.groupBy(paths, dirname)].map(([folder, scripts]) => ({
        folder,
        files: [...new Set(scripts.map((path) => basename(path)))].toSorted(),
      })),
      ...skillFolders.map((folder): FlowWatchTarget => ({
        folder: join(repoPath, folder),
        files: "any",
      })),
    ];
  }

  private checked(flows: Flow[], offered: readonly Flow[] = flows): Flow[] {
    return flows.map((flow) =>
      flow.problem === null
        ? { ...flow, problem: this.subFlows.problemOf({ flow, offered }) }
        : flow,
    );
  }

  private async offeredTo(
    { place, flow }: Found,
    start: StartRefAsk,
  ): Promise<Flow[]> {
    const callsAnother = flow.definition?.steps.some(
      (step) => step.kind === "flow",
    );
    return callsAnother === true ? this.offeredBeside(place, start) : [];
  }

  private async offeredBeside(
    place: Place,
    start: StartRefAsk = AT_BASE,
  ): Promise<Flow[]> {
    return this.offeredAmong(
      place,
      await this.readEach(await this.placesBeside(place, start)),
    );
  }

  private async placesBeside(
    { repoPath }: Pick<Place, "repoPath">,
    start: StartRefAsk,
  ): Promise<Place[]> {
    if (repoPath === null) {
      return this.placesService.all();
    }
    const repo = await this.repos.atRoot(repoPath);
    return repo === null
      ? this.placesService.ofRepos([])
      : this.placesService.startingAt([
          { repo, startRef: await this.repos.startRefOf(repo, start) },
        ]);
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

  public async find(
    id: string,
    start: StartRefAsk = AT_BASE,
  ): Promise<FoundRead | null> {
    const ref = this.entries.refOf(id);
    if (ref === null) {
      return null;
    }
    const places = await this.placesFor(ref, start);
    const place = places.find(
      (candidate) =>
        candidate.level === ref.level && candidate.repoPath === ref.repoPath,
    );
    if (place === undefined) {
      return null;
    }
    const { flows, ...read } = await this.read(place);
    const flow = flows.find((candidate) => candidate.ref.name === ref.name);
    return flow === undefined ? null : { ...read, place, flow };
  }

  private placesFor(ref: FlowRef, start: StartRefAsk): Promise<Place[]> {
    return ref.level === "organisation"
      ? this.placesService.ofRepos([])
      : this.placesBeside(ref, start);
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
