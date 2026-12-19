import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  FLOWS_FOLDER,
  ORGANISATION_FLOWS_FOLDER,
  PERSONAL_FLOWS_SHOWN,
  PERSONAL_LABEL,
  PROJECT_FLOWS_SHOWN,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowLevel,
  FlowOrigin,
  FlowRef,
  FlowLaunchFrom,
  FlowSource,
  LocalFlow,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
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
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { RepoAddedEvent } from "@repo/core/modules/repo/domain/repo/repo-added.event";
import { RepoBaseMovedEvent } from "@repo/core/modules/repo/domain/repo/repo-base-moved.event";
import {
  type RepoBase,
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
import {
  type Skill,
  SkillService,
} from "@repo/core/modules/skill/skill.service";

export interface Place {
  level: FlowLevel;
  repoPath: string | null;
  label: string;
  folder: string;
  heading: string;
  shown: string;
  skills: Skill[];
  plugin: PlacePlugin | null;
  base: RepoBase | null;
}

interface PlacePlugin {
  namespace: string;
  repository: string;
}

interface Found {
  place: Place;
  flow: Flow;
}

export interface FoundRead extends Found {
  base: RepoBase | null;
  locals: ReadonlyMap<string, LocalFlow>;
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
  locals: ReadonlyMap<string, LocalFlow>;
}

export interface LocalFlowAt {
  root: string;
  base: RepoBase;
  local: LocalFlow;
  draft: boolean;
}

export interface FlowChangeTarget {
  repoId: string;
  name: string;
  file: string;
  scripts: string[];
}

export interface WatchCatalogOptions {
  signal?: AbortSignal | undefined;
}

function watchTargetsOf({ folder, base }: Place): FlowWatchTarget[] {
  const flows: FlowWatchTarget = { folder, file: null };
  return base === null
    ? [flows]
    : [flows, { folder: dirname(base.refFile), file: basename(base.refFile) }];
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
    private readonly skills: SkillService,
    private readonly resolution: FlowResolutionDomainService,
    private readonly plugins: OrganisationPluginService,
    private readonly folders: FlowFolderWatchService,
    private readonly details: FlowDetailService,
    private readonly localChanges: FlowLocalChangesService,
    private readonly copies: LocalCopyDomainService,
    private readonly entries: FlowEntryService,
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
    const places = await this.places();
    const groups = await Promise.all(
      places.map(async (place) => ({
        kind: place.level,
        repoPath: place.repoPath,
        label: place.label,
        path: place.heading,
        flows: this.entries.entriesOf(await this.read(place), newIds),
      })),
    );
    return groups.filter((group) => group.flows.length > 0);
  }

  public async every(): Promise<Flow[]> {
    const read = await Promise.all(
      (await this.places()).map(async (place) => this.read(place)),
    );
    return read.flatMap(({ flows }) => flows);
  }

  public async launchable(
    repoId: string,
    from: FlowLaunchFrom,
  ): Promise<LaunchableFlows> {
    const places = await this.placesOf([await this.repos.get(repoId)]);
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
      flows: this.resolution.offered(read.map(({ flows }) => flows)),
      origins: new Map(
        read.flatMap(({ place, flows, base }) =>
          flows.map((flow) => [
            this.entries.idOf(flow.ref),
            { source: sourceOf({ place, flow, base }), dir: flowDirOf(place) },
          ]),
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

  public async changeTargetOf(id: string): Promise<FlowChangeTarget | null> {
    const found = await this.find(id);
    if (found?.place.level !== "project") {
      return null;
    }
    const repo = (await this.repos.all()).find(
      (candidate) => candidate.root === found.place.repoPath,
    );
    const flow = found.locals.get(found.flow.ref.name)?.flow ?? found.flow;
    return repo === undefined
      ? null
      : {
          repoId: repo.id,
          name: flow.ref.name,
          file: `${FLOWS_FOLDER}/${flow.file}`,
          scripts: this.copies.scriptsRunBy(flow.definition),
        };
  }

  public async placeOf(
    repoId: string,
    level: FlowLevel,
  ): Promise<Place | null> {
    const places = await this.placesOf([await this.repos.get(repoId)]);
    return places.find((candidate) => candidate.level === level) ?? null;
  }

  public async get(id: string): Promise<FlowDetailResponseDto | null> {
    const found = await this.find(id);
    if (found === null) {
      return null;
    }
    const local = await this.localOf(id);
    return {
      ...this.detailOf({
        ...found,
        file: found.flow.file,
        skills: await this.reader.skillsOf({
          ...found.place,
          flow: found.flow,
        }),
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
      const targets = (await this.places()).flatMap(watchTargetsOf);
      return this.readers === 0 ? [] : targets;
    });
  }

  private detailOf({
    skills,
    file,
    ...found
  }: FoundRead & {
    skills: Skill[];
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
      inputs: this.details.inputsOf(definition?.inputs ?? []),
      steps,
      problemDetail: this.entries.problemDetailOf(flow),
    };
  }

  public async find(id: string): Promise<FoundRead | null> {
    const ref = this.entries.refOf(id);
    if (ref === null) {
      return null;
    }
    const places = await this.places();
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

  private async atBaseOf(
    root: string,
  ): Promise<{ base: RepoBase | null; skills: Skill[] }> {
    const base = await this.repos.base({ root });
    return {
      base,
      skills: await this.skills.projectAt({
        root,
        commit: base?.commit ?? null,
      }),
    };
  }

  private async places(): Promise<Place[]> {
    return this.placesOf(await this.repos.all());
  }

  private async placesOf(listed: readonly RepoView[]): Promise<Place[]> {
    const repos = listed.toSorted((a, b) => a.name.localeCompare(b.name, "en"));
    const [plugin, organisation, personal, read] = await Promise.all([
      this.plugins.currentFolder(),
      this.skills.organisation(),
      this.skills.personal(),
      Promise.all(repos.map(async (repo) => this.atBaseOf(repo.root))),
    ]);
    const bases = read.map(({ base }) => base);
    const byRepo = read.map(({ skills }) => skills);
    const projects = repos.map((repo, index): Place => ({
      level: "project",
      repoPath: repo.root,
      label: repo.name,
      folder: join(repo.root, FLOWS_FOLDER),
      heading: PROJECT_FLOWS_SHOWN,
      shown: PROJECT_FLOWS_SHOWN,
      skills: this.skills.unique([...(byRepo[index] ?? []), ...organisation]),
      plugin: null,
      base: bases[index] ?? null,
    }));
    const organisationPlace: Place[] =
      plugin === null
        ? []
        : [
            {
              level: "organisation",
              repoPath: null,
              label: plugin.organisation,
              folder: join(plugin.path, ORGANISATION_FLOWS_FOLDER),
              heading: plugin.repository,
              shown: `${ORGANISATION_FLOWS_FOLDER}/`,
              skills: this.skills.unique(organisation),
              plugin: {
                namespace: plugin.namespace,
                repository: plugin.repository,
              },
              base: null,
            },
          ];
    return [
      ...organisationPlace,
      ...projects,
      {
        level: "personal",
        repoPath: null,
        label: PERSONAL_LABEL,
        folder: join(this.disk.home(), FLOWS_FOLDER),
        heading: PERSONAL_FLOWS_SHOWN,
        shown: PERSONAL_FLOWS_SHOWN,
        skills: this.skills.unique([
          ...personal,
          ...organisation,
          ...byRepo.flat(),
        ]),
        plugin: null,
        base: null,
      },
    ];
  }

  private changed(): void {
    this.changes += 1;
    const woken = this.wake;
    this.wake = Promise.withResolvers<void>();
    woken.resolve();
  }
}
