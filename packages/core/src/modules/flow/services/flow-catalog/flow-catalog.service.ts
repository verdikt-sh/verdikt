import { basename, dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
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
  FlowSource,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FlowResolutionDomainService,
  stepLabelOf,
} from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import type {
  FlowDetailResponseDto,
  FlowProblemDetailResponseDto,
  FlowStepResponseDto,
} from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type {
  FlowEntryResponseDto,
  FlowGroupResponseDto,
} from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import {
  FlowFolderReadService,
  type FlowsRead,
  flowDirOf,
} from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import {
  FlowFolderWatchService,
  type FlowWatchTarget,
} from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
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

interface Place {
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

const ORGANISATION_ID_PREFIX = "organisation::";

interface Found {
  place: Place;
  flow: Flow;
}

interface FoundRead extends Found {
  base: RepoBase | null;
}

function sourceOf({ place, flow, base }: FoundRead): FlowSource | null {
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
}

export interface WatchCatalogOptions {
  signal?: AbortSignal | undefined;
}

export function flowIdOf({ level, repoPath, name }: FlowRef): string {
  return `${level}:${repoPath ?? ""}:${name}`;
}

function flowRefOf(id: string): FlowRef | null {
  if (id.startsWith(ORGANISATION_ID_PREFIX)) {
    return {
      level: "organisation",
      repoPath: null,
      name: id.slice(ORGANISATION_ID_PREFIX.length),
    };
  }
  const first = id.indexOf(":");
  const last = id.lastIndexOf(":");
  const level = id.slice(0, first);
  if (first === last || (level !== "project" && level !== "personal")) {
    return null;
  }
  const repoPath = id.slice(first + 1, last);
  return {
    level,
    repoPath: level === "personal" || repoPath === "" ? null : repoPath,
    name: id.slice(last + 1),
  };
}

function problemDetailOf({
  file,
  problem,
}: Flow): FlowProblemDetailResponseDto | null {
  if (problem === null) {
    return null;
  }
  const shown = new FlowProblemVO(problem);
  return shown.isOfFile()
    ? {
        reason: shown.fullReason(),
        files: shown.filesOr(file),
        place: problem.place,
      }
    : null;
}

function entryOf({
  ref,
  file,
  definition,
  problem,
  draft,
}: Flow): FlowEntryResponseDto {
  const ofFile = problem !== null && new FlowProblemVO(problem).isOfFile();
  const steps = ofFile ? [] : (definition?.steps ?? []);
  return {
    id: flowIdOf(ref),
    token: `/${ref.name}`,
    name: ref.name,
    description: definition?.description ?? null,
    level: ref.level,
    repoPath: ref.repoPath,
    stepCount: steps.length,
    chain: steps.map(stepLabelOf),
    extension: new FlowFileNameVO({ file }).extension() ?? ".yaml",
    launchable: problem === null,
    problem: problem === null ? null : new FlowProblemVO(problem).summary(),
    draft,
  };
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
    const places = await this.places();
    const groups = await Promise.all(
      places.map(async (place) => ({
        kind: place.level,
        repoPath: place.repoPath,
        label: place.label,
        path: place.heading,
        flows: (await this.read(place)).flows.map(entryOf),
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

  public async offered(repoId: string): Promise<Flow[]> {
    return (await this.launchable(repoId)).flows;
  }

  public async launchable(repoId: string): Promise<LaunchableFlows> {
    const places = await this.placesOf([await this.repos.get(repoId)]);
    const read = await Promise.all(
      places.map(async (place) => ({ place, ...(await this.read(place)) })),
    );
    return {
      flows: this.resolution.offered(read.map(({ flows }) => flows)),
      origins: new Map(
        read.flatMap(({ place, flows, base }) =>
          flows.map((flow) => [
            flowIdOf(flow.ref),
            { source: sourceOf({ place, flow, base }), dir: flowDirOf(place) },
          ]),
        ),
      ),
    };
  }

  public async get(id: string): Promise<FlowDetailResponseDto | null> {
    const found = await this.find(id);
    if (found === null) {
      return null;
    }
    const file = found.flow.file;
    return this.detailOf({
      ...found,
      file,
      skills: await this.reader.skillsOf({ ...found.place, flow: found.flow }),
      editUrl: found.flow.draft
        ? null
        : await this.editUrlOf(found.place, file),
    });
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

  private async editUrlOf(place: Place, file: string): Promise<string | null> {
    if (place.plugin !== null) {
      return this.repos.gitHubFileUrl({
        repository: place.plugin.repository,
        path: `${ORGANISATION_FLOWS_FOLDER}/${file}`,
      });
    }
    return place.repoPath === null
      ? null
      : this.repos.gitHubFileUrlOf({
          root: place.repoPath,
          path: `${FLOWS_FOLDER}/${file}`,
        });
  }

  private detailOf({
    skills,
    file,
    editUrl,
    ...found
  }: FoundRead & {
    skills: Skill[];
    file: string;
    editUrl: string | null;
  }): FlowDetailResponseDto {
    const { place, flow } = found;
    const known = new Set(skills.map((skill) => skill.name));
    const descriptions = new Map(
      skills.map((skill) => [skill.name, skill.description]),
    );
    const { chain: _chain, extension: _extension, ...summary } = entryOf(flow);
    const definition = flow.definition;
    const steps = (definition?.steps ?? []).map(
      (step, index): FlowStepResponseDto => {
        const problem =
          flow.problem?.step === index
            ? flow.problem.reason
            : this.resolution.stepProblem({
                step,
                index,
                skills: known,
                level: place.level,
              });
        return step.kind === "skill"
          ? {
              skill: step.skill,
              args: step.args,
              description: descriptions.get(step.skill) ?? null,
              transition: step.transition,
              model: step.model,
              effort: step.effort,
              problem,
            }
          : {
              skill: stepLabelOf(step),
              args: null,
              description: null,
              transition: step.kind === "script" ? "goes-on" : "waits",
              model: null,
              effort: null,
              problem,
            };
      },
    );
    return {
      ...summary,
      editUrl,
      source: sourceOf(found),
      label: place.plugin?.repository ?? place.label,
      path: `${place.shown}${file}`,
      defaults: {
        model: definition?.model ?? null,
        effort: definition?.effort ?? null,
        permissions: definition?.permissions ?? null,
      },
      steps,
      problemDetail: problemDetailOf(flow),
    };
  }

  private async find(id: string): Promise<FoundRead | null> {
    const ref = flowRefOf(id);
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
    const { flows, base } = await this.read(place);
    const flow = flows.find((candidate) => candidate.ref.name === ref.name);
    return flow === undefined ? null : { place, flow, base };
  }

  private read(place: Place): Promise<FlowsRead> {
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
