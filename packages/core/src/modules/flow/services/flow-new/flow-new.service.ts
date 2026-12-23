import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  NEW_FLOW_REPOSITORY,
  type NewFlowRepositoryPort,
} from "@repo/core/modules/flow/database/new-flow/new-flow.repository.port";
import type { FlowTarget } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.types";
import {
  FlowNameRefusedException,
  FlowNameTakenException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import { NewFlowNameVO } from "@repo/core/modules/flow/domain/new-flow-name/new-flow-name.vo";
import { NewFlowAggregate } from "@repo/core/modules/flow/domain/new-flow/new-flow.aggregate";
import { FlowNewPlaceService } from "@repo/core/modules/flow/services/flow-new-place/flow-new-place.service";

export interface NewFlowTargetInput {
  repoId: string | null;
  level: NewFlowLevel;
  name: string;
  from: string | null;
}

export interface NewFlowFileInput extends Omit<NewFlowTargetInput, "from"> {}

@Injectable()
export class FlowNewService {
  public constructor(
    @Inject(NEW_FLOW_REPOSITORY)
    private readonly records: NewFlowRepositoryPort,
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly places: FlowNewPlaceService,
    private readonly clock: ClockService,
  ) {}

  public async targetOf({
    repoId,
    level,
    name,
    from,
  }: NewFlowTargetInput): Promise<FlowTarget> {
    const place = await this.freePlaceOf({ repoId, level, name });
    const copy = from === null ? null : await this.places.copyOf(from);
    if (from !== null && copy === null) {
      throw new FlowNotFoundException("no flow to copy has this id", {
        metadata: { id: from },
      });
    }
    return {
      id: place.id,
      name,
      level,
      purpose: "new",
      repoId: level === "personal" ? null : repoId,
      dir: place.dir,
      file: join(place.dir, place.path),
      shown: place.shown,
      scripts: [],
      skills: place.skills,
      before: null,
      copy,
    };
  }

  public async keep({
    id,
    name,
    shown,
  }: Pick<FlowTarget, "id" | "name" | "shown">): Promise<void> {
    await this.records.save(
      NewFlowAggregate.of({
        flowId: id,
        name,
        path: shown,
        at: this.clock.now(),
      }),
    );
  }

  public async createEmpty(
    input: NewFlowFileInput,
  ): Promise<{ id: string; file: string }> {
    const place = await this.freePlaceOf(input);
    if (!(await this.disk.createFile({ place: place.dir, path: place.path }))) {
      throw new FlowNameTakenException("a file already has this flow's name", {
        metadata: { id: place.id },
      });
    }
    await this.keep({ ...place, name: input.name });
    return { id: place.id, file: join(place.dir, place.path) };
  }

  public async ids(): Promise<ReadonlySet<string>> {
    return new Set((await this.records.findAll()).map((record) => record.id));
  }

  public async forget(id: string): Promise<void> {
    const record = await this.records.getById(id);
    if (record !== null) {
      await this.records.delete(record);
    }
  }

  private async freePlaceOf({ repoId, level, name }: NewFlowFileInput) {
    const named = new NewFlowNameVO({ name });
    if (!named.isValid()) {
      throw new FlowNameRefusedException("a flow name is not valid", {
        metadata: { name },
      });
    }
    const place = await this.places.placeOf({
      repoId,
      level,
      name,
      file: named.file(),
    });
    if (place.taken) {
      throw new FlowNameTakenException("a flow already has this name here", {
        metadata: { id: place.id },
      });
    }
    return place;
  }
}
