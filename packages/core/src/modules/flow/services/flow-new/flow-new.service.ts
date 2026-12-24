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
import {
  FlowLocalNotDiscardedException,
  FlowNameRefusedException,
  FlowNameTakenException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ListedLocalFile } from "@repo/core/modules/flow/domain/flow/local-flow.types";
import { NewFlowNameVO } from "@repo/core/modules/flow/domain/new-flow-name/new-flow-name.vo";
import { NewFlowAggregate } from "@repo/core/modules/flow/domain/new-flow/new-flow.aggregate";
import {
  FlowLocalChangesService,
  type LocalFilesDiscarded,
} from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";
import {
  type FlowCopySource,
  FlowNewPlaceService,
} from "@repo/core/modules/flow/services/flow-new-place/flow-new-place.service";

export interface NewFlowTargetInput {
  repoId: string;
  level: NewFlowLevel;
  name: string;
  from: string | null;
}

export interface NewFlowTarget {
  id: string;
  name: string;
  dir: string;
  path: string;
  shown: string;
  copy: FlowCopySource | null;
}

export interface NewFlowAsked {
  target: NewFlowTarget;
  request: string | null;
  taskId: string | null;
  sessionId: string | null;
}

export interface NewFlowView {
  id: string;
  name: string;
  path: string;
  request: string | null;
  taskId: string | null;
  sessionId: string | null;
  files: ListedLocalFile[];
}

export interface NewFlowDiscard {
  id: string;
  files: readonly ListedLocalFile[];
}

@Injectable()
export class FlowNewService {
  public constructor(
    @Inject(NEW_FLOW_REPOSITORY)
    private readonly records: NewFlowRepositoryPort,
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly places: FlowNewPlaceService,
    private readonly changes: FlowLocalChangesService,
    private readonly clock: ClockService,
  ) {}

  public async targetOf({
    repoId,
    level,
    name,
    from,
  }: NewFlowTargetInput): Promise<NewFlowTarget> {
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
    const copy = from === null ? null : await this.places.copyOf(from);
    if (from !== null && copy === null) {
      throw new FlowNotFoundException("no flow to copy has this id", {
        metadata: { id: from },
      });
    }
    return {
      id: place.id,
      name,
      dir: place.dir,
      path: place.path,
      shown: place.shown,
      copy,
    };
  }

  public async asked({
    target,
    request,
    taskId,
    sessionId,
  }: NewFlowAsked): Promise<void> {
    await this.records.save(
      NewFlowAggregate.of({
        flowId: target.id,
        name: target.name,
        path: target.shown,
        request,
        taskId,
        sessionId,
        at: this.clock.now(),
      }),
    );
  }

  public async createEmpty(
    input: Omit<NewFlowTargetInput, "from">,
  ): Promise<NewFlowTarget> {
    const target = await this.targetOf({ ...input, from: null });
    if (
      !(await this.disk.createFile({ place: target.dir, path: target.path }))
    ) {
      throw new FlowNameTakenException("a file already has this flow's name", {
        metadata: { id: target.id },
      });
    }
    await this.asked({ target, request: null, taskId: null, sessionId: null });
    return target;
  }

  public async of(id: string): Promise<NewFlowView | null> {
    const record = await this.records.getById(id);
    if (record === null) {
      return null;
    }
    const files = await this.places.filesOf(id);
    return {
      id: record.flowId,
      name: record.name,
      path: record.path,
      request: record.request,
      taskId: record.taskId,
      sessionId: record.sessionId,
      files: files === null ? [] : await this.changes.listed(files),
    };
  }

  public async askedTaskIds(): Promise<string[]> {
    return (await this.records.findAll()).flatMap(({ taskId }) =>
      taskId === null ? [] : [taskId],
    );
  }

  public async launched(id: string): Promise<void> {
    const record = await this.records.getById(id);
    if (record !== null) {
      await this.records.delete(record);
    }
  }

  public async discard({
    id,
    files: listed,
  }: NewFlowDiscard): Promise<LocalFilesDiscarded> {
    const record = await this.records.getById(id);
    if (record === null) {
      throw new FlowNotFoundException("no new flow has this id", {
        metadata: { id },
      });
    }
    const files = await this.places.filesOf(id);
    const discarded =
      files === null
        ? { restored: 0, deleted: 0, kept: 0 }
        : await this.changes.discard({ ...files, listed });
    const left = files?.files.length ?? 0;
    if (left > 0 && discarded?.restored === 0 && discarded.deleted === 0) {
      throw new FlowLocalNotDiscardedException(
        "the files of a new flow changed since they were listed",
        { metadata: { id } },
      );
    }
    if (discarded === null) {
      throw new FlowLocalNotDiscardedException(
        "some files of a new flow could not be removed",
        { metadata: { id } },
      );
    }
    await this.records.delete(record);
    return discarded;
  }
}
