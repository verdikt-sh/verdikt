import { dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  FLOW_CONVERSATION_REPOSITORY,
  type FlowConversationRepositoryPort,
} from "@repo/core/modules/flow/database/flow-conversation/flow-conversation.repository.port";
import {
  FlowConversationAggregate,
  type FlowConversationPurpose,
} from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.aggregate";
import type { FlowTarget } from "@repo/core/modules/flow/domain/flow-conversation/flow-conversation.types";
import { FLOWS_FOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import { FlowFolderNotMadeException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { NewFlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowNewService } from "@repo/core/modules/flow/services/flow-new/flow-new.service";

export interface FlowConversationStart {
  target: FlowTarget;
  request: string;
  taskId: string;
  sessionId: string;
}

export interface FlowConversationView {
  taskId: string;
  sessionId: string;
  flowId: string;
  flowName: string;
  level: NewFlowLevel;
  path: string;
  request: string;
  purpose: FlowConversationPurpose;
  written: boolean;
  startedAt: Date;
}

function viewOf(conversation: FlowConversationAggregate): FlowConversationView {
  return {
    taskId: conversation.taskId,
    sessionId: conversation.sessionId,
    flowId: conversation.flowId,
    flowName: conversation.flowName,
    level: conversation.level,
    path: conversation.path,
    request: conversation.request,
    purpose: conversation.purpose,
    written: conversation.writtenAt !== null,
    startedAt: conversation.createdAt,
  };
}

@Injectable()
export class FlowConversationsService {
  public constructor(
    @Inject(FLOW_CONVERSATION_REPOSITORY)
    private readonly records: FlowConversationRepositoryPort,
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly newFlows: FlowNewService,
    private readonly clock: ClockService,
  ) {}

  public async started({
    target,
    request,
    taskId,
    sessionId,
  }: FlowConversationStart): Promise<void> {
    const at = this.clock.now();
    await this.records.save(
      FlowConversationAggregate.of({
        taskId,
        sessionId,
        flowId: target.id,
        flowName: target.name,
        level: target.level,
        path: target.shown,
        request,
        purpose: target.purpose,
        before: target.before,
        writtenAt: target.purpose === "new" ? null : at,
        at,
      }),
    );
    if (target.purpose === "new") {
      await this.newFlows.keep(target);
    }
  }

  public async folderReady({ dir }: Pick<FlowTarget, "dir">): Promise<void> {
    if (!(await this.disk.makeFolder(dir))) {
      throw new FlowFolderNotMadeException(
        "the folder of a personal flow could not be made",
        { metadata: { dir } },
      );
    }
  }

  public personalFolder(): string {
    return dirname(join(this.disk.home(), FLOWS_FOLDER));
  }

  public async all(): Promise<FlowConversationView[]> {
    return (await this.records.findAll()).map(viewOf);
  }

  public async of(taskId: string): Promise<FlowConversationView | null> {
    const conversation = await this.records.getById(taskId);
    return conversation === null ? null : viewOf(conversation);
  }

  public async fileSeen(taskId: string): Promise<void> {
    const conversation = await this.records.getById(taskId);
    if (conversation?.fileSeen(this.clock.now()) === true) {
      await this.records.save(conversation);
    }
  }

  public async thatWrote(flowId: string): Promise<string[]> {
    return (await this.records.findAll())
      .filter((conversation) => conversation.wrote(flowId))
      .map(({ taskId }) => taskId);
  }
}
