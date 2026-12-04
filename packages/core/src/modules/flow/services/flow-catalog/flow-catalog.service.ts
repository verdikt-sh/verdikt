import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  FLOW_FILE_EXTENSION,
  FLOW_NAME,
  FLOWS_FOLDER,
  ORGANISATION_EDIT_URL,
  ORGANISATION_FLOWS_FOLDER,
  PERSONAL_FLOWS_SHOWN,
  PERSONAL_LABEL,
  PROJECT_FLOWS_SHOWN,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowDocumentEdit,
  FlowEdit,
  FlowLevel,
  FlowRef,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type {
  FlowEntryResponseDto,
  FlowGroupResponseDto,
} from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";
import { FlowFolderWatchService } from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { RepoAddedEvent } from "@repo/core/modules/repo/domain/repo/repo-added.event";
import {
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

function unique(skills: readonly Skill[]): Skill[] {
  const byName = new Map(skills.map((skill) => [skill.name, skill]));
  return [...byName.values()].toSorted((a, b) =>
    a.name.localeCompare(b.name, "en"),
  );
}

function fileNameOf({ plugin }: Place, name: string): string {
  return plugin === null ? name : name.slice(plugin.namespace.length + 1);
}

function editUrlOf(place: Place, name: string): string | null {
  return place.plugin === null
    ? null
    : `${ORGANISATION_EDIT_URL}/${place.plugin.repository}/blob/HEAD/${ORGANISATION_FLOWS_FOLDER}/${fileNameOf(place, name)}${FLOW_FILE_EXTENSION}`;
}

function entryOf({ ref, definition, problem }: Flow): FlowEntryResponseDto {
  const steps = definition?.steps ?? [];
  return {
    id: flowIdOf(ref),
    token: `/${ref.name}`,
    name: ref.name,
    description: definition?.description ?? null,
    level: ref.level,
    repoPath: ref.repoPath,
    stepCount: steps.length,
    chain: steps.map((step) =>
      step.kind === "skill" ? step.skill : step.type,
    ),
    launchable: problem === null,
    problem,
  };
}

@Injectable()
@EventsHandler(RepoAddedEvent)
export class FlowCatalogService implements IEventHandler<RepoAddedEvent> {
  private changes = 0;
  private wake = Promise.withResolvers<void>();
  private readers = 0;

  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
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
        flows: (await this.flowsIn(place)).map(entryOf),
      })),
    );
    return groups.filter((group) => group.flows.length > 0);
  }

  public async offered(repoId: string): Promise<Flow[]> {
    const places = await this.placesOf([await this.repos.get(repoId)]);
    return this.resolution.offered(
      await Promise.all(places.map((place) => this.flowsIn(place))),
    );
  }

  public async get(id: string): Promise<FlowDetailResponseDto | null> {
    const found = await this.find(id);
    return found === null ? null : this.detailOf(found);
  }

  public async create(): Promise<string> {
    const folder = join(this.disk.home(), FLOWS_FOLDER);
    const name = await this.disk.create(folder);
    this.changed();
    return flowIdOf({ level: "personal", repoPath: null, name });
  }

  public async edit(
    id: string,
    edit: FlowEdit,
  ): Promise<FlowDetailResponseDto> {
    const found = await this.find(id);
    if (found === null) {
      throw new ArgumentInvalidException("no flow has this id", {
        metadata: { id },
      });
    }
    if (found.place.plugin !== null) {
      throw new ArgumentInvalidException(
        "an organisation flow is edited on GitHub",
        { metadata: { id } },
      );
    }
    const file = { folder: found.place.folder, name: found.flow.ref.name };
    let name = file.name;
    if (edit.kind === "rename") {
      name = this.checkedName(edit.name);
      if (name !== file.name) {
        await this.disk.rename(file, name);
      }
    } else {
      await this.disk.write(file, this.checked(found, edit));
    }
    this.changed();
    const edited = await this.get(flowIdOf({ ...found.flow.ref, name }));
    if (edited === null) {
      throw new ArgumentInvalidException("the edited flow is gone", {
        metadata: { id },
      });
    }
    return edited;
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
      const folders = (await this.places()).map((place) => place.folder);
      return this.readers === 0 ? [] : folders;
    });
  }

  private checkedName(name: string): string {
    const trimmed = name.trim().replace(/^\//u, "");
    if (!FLOW_NAME.test(trimmed)) {
      throw new ArgumentInvalidException(
        "a flow name holds letters, digits, dots, dashes and underscores",
        { metadata: { name } },
      );
    }
    return trimmed;
  }

  private checked(
    { place, flow }: Found,
    edit: FlowDocumentEdit,
  ): FlowDocumentEdit {
    if (flow.definition === null) {
      throw new ArgumentInvalidException("the flow file could not be read", {
        metadata: { name: flow.ref.name },
      });
    }
    if (
      edit.kind === "addStep" &&
      !place.skills.some((skill) => skill.name === edit.skill)
    ) {
      throw new ArgumentInvalidException("this flow cannot call this skill", {
        metadata: { skill: edit.skill, level: place.level },
      });
    }
    if (
      "index" in edit &&
      (edit.index < 0 || edit.index >= flow.definition.steps.length)
    ) {
      throw new ArgumentInvalidException("the flow has no step at this place", {
        metadata: { index: edit.index },
      });
    }
    return edit;
  }

  private detailOf({ place, flow }: Found): FlowDetailResponseDto {
    const known = new Set(place.skills.map((skill) => skill.name));
    const descriptions = new Map(
      place.skills.map((skill) => [skill.name, skill.description]),
    );
    const { chain: _chain, ...summary } = entryOf(flow);
    const definition = flow.definition;
    return {
      ...summary,
      editable: place.plugin === null,
      editUrl: editUrlOf(place, flow.ref.name),
      label: place.plugin?.repository ?? place.label,
      path: `${place.shown}${fileNameOf(place, flow.ref.name)}${FLOW_FILE_EXTENSION}`,
      defaults: {
        model: definition?.model ?? null,
        effort: definition?.effort ?? null,
        permissions: definition?.permissions ?? null,
      },
      steps: (definition?.steps ?? []).map((step, index) => {
        const problem = this.resolution.stepProblem({
          step,
          index,
          skills: known,
          level: place.level,
        });
        return step.kind === "skill"
          ? {
              skill: step.skill,
              description: descriptions.get(step.skill) ?? null,
              transition: step.transition,
              model: step.model,
              effort: step.effort,
              problem,
            }
          : {
              skill: step.type,
              description: null,
              transition: "waits",
              model: null,
              effort: null,
              problem,
            };
      }),
      allowedSkills: place.skills.map(({ name, description }) => ({
        name,
        description,
      })),
    };
  }

  private async find(id: string): Promise<Found | null> {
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
    const flow = (await this.flowsIn(place)).find(
      (candidate) => candidate.ref.name === ref.name,
    );
    return flow === undefined ? null : { place, flow };
  }

  private async flowsIn(place: Place): Promise<Flow[]> {
    return this.resolution.inFolder({
      level: place.level,
      repoPath: place.repoPath,
      files: await this.disk.files(place.folder),
      skills: place.skills.map((skill) => skill.name),
      namespace: place.plugin?.namespace ?? null,
    });
  }

  private async places(): Promise<Place[]> {
    return this.placesOf(await this.repos.all());
  }

  private async placesOf(listed: readonly RepoView[]): Promise<Place[]> {
    const repos = listed.toSorted((a, b) => a.name.localeCompare(b.name, "en"));
    const [plugin, organisation, personal, ...byRepo] = await Promise.all([
      this.plugins.folder(),
      this.skills.organisation(),
      this.skills.personal(),
      ...repos.map((repo) => this.skills.project(repo.id)),
    ]);
    const projects = repos.map((repo, index): Place => ({
      level: "project",
      repoPath: repo.root,
      label: repo.name,
      folder: join(repo.root, FLOWS_FOLDER),
      heading: PROJECT_FLOWS_SHOWN,
      shown: PROJECT_FLOWS_SHOWN,
      skills: unique([...(byRepo[index] ?? []), ...organisation]),
      plugin: null,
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
              skills: unique(organisation),
              plugin: {
                namespace: plugin.namespace,
                repository: plugin.repository,
              },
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
        skills: unique([...personal, ...organisation, ...byRepo.flat()]),
        plugin: null,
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
