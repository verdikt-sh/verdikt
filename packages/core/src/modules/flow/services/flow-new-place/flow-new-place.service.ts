import { join, relative } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LocalFileChange } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import {
  FlowCatalogService,
  type FoundRead,
} from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import { flowDirOf } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";

export interface NewFlowPlaceInput {
  repoId: string;
  level: NewFlowLevel;
  name: string;
  file: string;
}

export interface NewFlowPlace {
  id: string;
  dir: string;
  path: string;
  shown: string;
  taken: boolean;
}

export interface FlowCopySource {
  file: string;
  shown: string;
  dir: string;
  scripts: string[];
}

export interface NewFlowFiles {
  root: string;
  base: RepoBase | null;
  files: LocalFileChange[];
  onlyWith: string | null;
}

@Injectable()
export class FlowNewPlaceService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly catalog: FlowCatalogService,
    private readonly entries: FlowEntryService,
    private readonly copies: LocalCopyDomainService,
    private readonly repos: RepoService,
  ) {}

  public async placeOf({
    repoId,
    level,
    name,
    file,
  }: NewFlowPlaceInput): Promise<NewFlowPlace> {
    const place = await this.catalog.placeOf(repoId, level);
    if (place === null) {
      throw new FlowNotFoundException("this repo has no such flows folder", {
        metadata: { repoId, level },
      });
    }
    const [{ flows }, files] = await Promise.all([
      this.catalog.read(place),
      this.disk.files(place.folder),
    ]);
    return {
      id: this.entries.idOf({ level, repoPath: place.repoPath, name }),
      dir: flowDirOf(place),
      path: relative(flowDirOf(place), join(place.folder, file)),
      shown: `${place.shown}${file}`,
      taken:
        flows.some((flow) => flow.ref.name === name) ||
        files.some((flow) => flow.name === name),
    };
  }

  public async copyOf(id: string): Promise<FlowCopySource | null> {
    const found = await this.catalog.find(id);
    if (found === null) {
      return null;
    }
    const { place, flow } = found;
    return {
      file: join(place.folder, flow.file),
      shown: `${place.shown}${flow.file}`,
      dir: flowDirOf(place),
      scripts: this.copies.scriptsRunBy(flow.definition, place.level),
    };
  }

  public async filesOf(id: string): Promise<NewFlowFiles | null> {
    const found = await this.catalog.find(id);
    if (found === null) {
      return null;
    }
    const { place, flow, base, locals } = found;
    const own: LocalFileChange = {
      path: relative(flowDirOf(place), join(place.folder, flow.file)),
      change: "new",
      discarded: true,
    };
    const isOwn = await this.isRunByNoOther(found);
    if (place.level === "project" && place.repoPath !== null) {
      const root = place.repoPath;
      const scripts = this.copies
        .scriptsRunBy(flow.definition, place.level)
        .filter(isOwn);
      const local = (locals.get(flow.ref.name)?.files ?? []).filter(
        ({ path, discarded }) =>
          discarded && (path === own.path || scripts.includes(path)),
      );
      if (base === null) {
        return {
          root,
          base,
          files:
            place.base === null && (await this.isUncommitted(root, own.path))
              ? [own]
              : [],
          onlyWith: own.path,
        };
      }
      return {
        root,
        base,
        files: flow.draft
          ? [own, ...local.filter(({ path }) => path !== own.path)]
          : local,
        onlyWith:
          flow.draft || local.some(({ path }) => path === own.path)
            ? own.path
            : null,
      };
    }
    const scripts = await Promise.all(
      this.copies
        .scriptsRunBy(flow.definition, place.level)
        .filter(isOwn)
        .map(async (path) => ({
          path,
          there: await this.disk.scriptAt({ place: flowDirOf(place), path }),
        })),
    );
    return {
      root: flowDirOf(place),
      base: null,
      files: [
        own,
        ...scripts
          .filter(({ there }) => there.kind === "file")
          .map(({ path }): LocalFileChange => ({
            path,
            change: "new",
            discarded: true,
          })),
      ],
      onlyWith: own.path,
    };
  }

  private async isUncommitted(root: string, path: string): Promise<boolean> {
    return (
      (await this.repos.baseFile({
        root,
        commit: "HEAD",
        path,
        maxBytes: 0,
      })) === null
    );
  }

  private async isRunByNoOther({
    place,
    flow,
  }: Pick<FoundRead, "place" | "flow">): Promise<(path: string) => boolean> {
    const { flows, locals } = await this.catalog.read(place);
    const others = [
      ...flows,
      ...[...locals.values()].map((local) => local.flow),
    ].filter((other) => other.ref.name !== flow.ref.name);
    if (others.some((other) => other.definition === null)) {
      return () => false;
    }
    const runByOthers = new Set(
      others.flatMap((other) =>
        this.copies.scriptsRunBy(other.definition, place.level),
      ),
    );
    return (path) => !runByOthers.has(path);
  }
}
