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
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import { flowDirOf } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import type { RepoBase } from "@repo/core/modules/repo/repo.service";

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
}

@Injectable()
export class FlowNewPlaceService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly catalog: FlowCatalogService,
    private readonly entries: FlowEntryService,
    private readonly copies: LocalCopyDomainService,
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
    };
    if (place.level === "project" && place.repoPath !== null) {
      const scripts = this.copies.scriptsRunBy(flow.definition, place.level);
      const local = locals.get(flow.ref.name) ?? null;
      return local === null || base === null
        ? { root: place.repoPath, base: null, files: [own] }
        : {
            root: place.repoPath,
            base,
            files: local.files.filter(
              ({ path }) => path === own.path || scripts.includes(path),
            ),
          };
    }
    const { flows } = await this.catalog.read(place);
    const runByOthers = new Set(
      flows
        .filter((other) => other.ref.name !== flow.ref.name)
        .flatMap((other) =>
          this.copies.scriptsRunBy(other.definition, place.level),
        ),
    );
    return {
      root: flowDirOf(place),
      base: null,
      files: [
        own,
        ...this.copies
          .scriptsRunBy(flow.definition, place.level)
          .filter((script) => !runByOthers.has(script))
          .map((path): LocalFileChange => ({ path, change: "new" })),
      ],
    };
  }
}
