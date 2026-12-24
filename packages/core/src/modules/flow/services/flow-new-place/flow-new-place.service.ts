import { join, relative } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type { FlowCopySource } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.types";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import {
  FlowFolderReadService,
  flowDirOf,
} from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";

export interface NewFlowPlaceInput {
  repoId: string | null;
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
  skills: string[];
}

@Injectable()
export class FlowNewPlaceService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly catalog: FlowCatalogService,
    private readonly entries: FlowEntryService,
    private readonly reader: FlowFolderReadService,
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
    const [{ flows }, files, skills] = await Promise.all([
      this.catalog.read(place),
      this.disk.files(place.folder),
      this.reader.workingTreeSkillsOf(place),
    ]);
    const wanted = name.toLowerCase();
    return {
      id: this.entries.idOf({ level, repoPath: place.repoPath, name }),
      dir: flowDirOf(place),
      path: relative(flowDirOf(place), join(place.folder, file)),
      shown: `${place.shown}${file}`,
      skills: skills.map((skill) => skill.name),
      taken:
        flows.some((flow) => flow.ref.name.toLowerCase() === wanted) ||
        files.some((flow) => flow.name.toLowerCase() === wanted),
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
}
