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
  FlowSource,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { CheckedOutLocalFlow } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import type { GetFlowProps } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { FlowGroupResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { FlowDetailService } from "@repo/core/modules/flow/services/flow-detail/flow-detail.service";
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
import type { McpDeclarations } from "@repo/core/modules/mcp-server/mcp-server.service";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { RepoAddedEvent } from "@repo/core/modules/repo/domain/repo/repo-added.event";
import { RepoBaseMovedEvent } from "@repo/core/modules/repo/domain/repo/repo-base-moved.event";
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
  deleted: ReadonlySet<string>;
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
@EventsHandler(RepoAddedEvent, RepoBaseMovedEvent)
export class FlowCatalogService implements IEventHandler<
  RepoAddedEvent | RepoBaseMovedEvent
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
    private readonly copies: LocalCopyDomainService,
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
    const groups = reads.map(({ place, read }) => ({
      kind: place.level,
      repoPath: place.repoPath,
      label: place.label,
      path: place.heading,
      flows: this.entries.entriesOf({
        ...read,
        flows: this.checked(read.flows, this.offeredAmong(place, reads)),
      }),
    }));
    return groups.filter((group) => group.flows.length > 0);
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
    repoId: string,
    level: FlowLevel,
  ): Promise<Place | null> {
    const places = await this.placesService.ofRepos([
      await this.repos.get(repoId),
    ]);
    return places.find((candidate) => candidate.level === level) ?? null;
  }

  public async get({
    id,
    from,
  }: GetFlowProps): Promise<FlowDetailResponseDto | null> {
    const found = await this.find(id);
    if (found === null) {
      return null;
    }
    const local = this.localIn(found);
    const { place, flow } = found;
    const shown = from === "local" ? (local?.local.flow ?? flow) : flow;
    const offered = await this.offeredTo({ place, flow: shown });
    const checked = this.checked([shown], offered)[0] ?? shown;
    return {
      ...this.detailOf({
        ...found,
        flow: { ...checked, draft: flow.draft },
        file: shown.file,
        skills: await this.reader.skillsOf({ ...place, flow: shown }),
        servers: await this.reader.serversOf({ ...place, flow: shown }),
      }),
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
        (await this.placesService.all()).map(async (place) => [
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

  private detailOf({
    skills,
    servers,
    file,
    ...found
  }: FoundRead & {
    skills: Skill[];
    servers: McpDeclarations;
    file: string;
  }): Omit<FlowDetailResponseDto, "localChanges"> {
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
    } = this.entries.entryOf(flow, this.entries.onThisComputer(flow, found));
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

  private async offeredTo({ place, flow }: Found): Promise<Flow[]> {
    const callsAnother = flow.definition?.steps.some(
      (step) => step.kind === "flow",
    );
    return callsAnother === true
      ? this.offeredAmong(place, await this.readAll())
      : [];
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
    return Promise.all(
      (await this.placesService.all()).map(async (place) => ({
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
    const places = await this.placesFor(ref);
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

  private async placesFor({ level, repoPath }: FlowRef): Promise<Place[]> {
    const repos = await this.repos.all();
    return this.placesService.ofRepos(
      level === "project"
        ? repos.filter((repo) => repo.root === repoPath)
        : level === "organisation"
          ? []
          : repos,
    );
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
