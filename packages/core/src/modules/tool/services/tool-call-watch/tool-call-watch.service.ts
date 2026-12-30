import { Inject, Injectable } from "@nestjs/common";
import {
  leftOf,
  VersionedStream,
} from "@repo/core/libs/async/versioned-stream";
import {
  LOG_LIMITS,
  type LogBuffer,
  type LogPiece,
  OutputLog,
} from "@repo/core/libs/process/output-log";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  TOOL_CALL_REPOSITORY,
  type ToolCallRepositoryPort,
} from "@repo/core/modules/tool/database/tool-call/tool-call.repository.port";
import type { ToolCallAggregate } from "@repo/core/modules/tool/domain/tool-call/tool-call.aggregate";
import type { ToolCallLog } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import { ToolCallNotFoundException } from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import type {
  ToolCallChangeResponseDto,
  ToolCallDetailResponseDto,
} from "@repo/core/modules/tool/mappers/tool-call.response.dto";
import {
  ToolCatalogService,
  type WatchToolsOptions,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolTaskService } from "@repo/core/modules/tool/services/tool-task/tool-task.service";

export interface WatchToolCallInput {
  callId: string;
  after: number;
}

export interface WatchSpaceToolCallInput extends WatchToolCallInput {
  orgId: string | null;
}

export interface LiveToolCall {
  readonly call: ToolCallAggregate;
  readonly log: LogBuffer;
  readonly stop: AbortController;
  readonly done: PromiseWithResolvers<void>;
  hasTurn: boolean;
  mayHaveStarted: boolean;
  refusal: string | null;
  isOver: boolean;
  version: number;
  wake: PromiseWithResolvers<void>;
}

function notKept(callId: string): ToolCallNotFoundException {
  return new ToolCallNotFoundException("this call of a tool is not kept", {
    metadata: { callId },
  });
}

@Injectable()
export class ToolCallWatchService {
  private readonly live = new Map<string, LiveToolCall>();
  private readonly logs = new OutputLog();
  private readonly changes = new VersionedStream<null>({ same: () => false });
  private readonly taskVersions = new Map<string, number>();

  public constructor(
    @Inject(TOOL_CALL_REPOSITORY)
    private readonly calls: ToolCallRepositoryPort,
    private readonly secrets: FlowSecretService,
    private readonly catalog: ToolCatalogService,
    private readonly tasks: ToolTaskService,
  ) {}

  public open(call: ToolCallAggregate): LiveToolCall {
    const live: LiveToolCall = {
      call,
      log: this.logs.buffer(LOG_LIMITS, {
        text: (text) => this.secrets.maskText(text),
        cutAt: (text) => this.secrets.logCutAt(text),
      }),
      stop: new AbortController(),
      done: Promise.withResolvers<void>(),
      hasTurn: false,
      mayHaveStarted: false,
      refusal: null,
      isOver: false,
      version: 0,
      wake: Promise.withResolvers<void>(),
    };
    this.live.set(call.id, live);
    this.told(call);
    return live;
  }

  public find(callId: string): LiveToolCall | null {
    return this.live.get(callId) ?? null;
  }

  public unfinished(): LiveToolCall[] {
    return [...this.live.values()].filter(({ call }) => call.endedAt === null);
  }

  public take(live: LiveToolCall, piece: LogPiece): void {
    this.logs.take(live.log, piece);
    this.woken(live);
  }

  public closeLog(live: LiveToolCall): ToolCallLog {
    this.logs.flush(live.log);
    return this.logs.log(live.log);
  }

  public changed(live: LiveToolCall): void {
    live.version += 1;
    this.woken(live);
    this.told(live.call);
  }

  public ended(live: LiveToolCall, { isSaved }: { isSaved: boolean }): void {
    if (isSaved) {
      this.live.delete(live.call.id);
    }
    live.isOver = true;
    this.changed(live);
    live.done.resolve();
  }

  public async *watchCalls({
    signal,
  }: WatchToolsOptions): AsyncGenerator<Record<string, never>> {
    const changes = this.changes.changes({
      after: this.changes.latest?.next ?? 0,
      signal,
    });
    while ((await changes.next()).done !== true) {
      yield {};
    }
  }

  public async *watchTaskCalls(
    taskId: string,
    options: WatchToolsOptions,
  ): AsyncGenerator<Record<string, never>> {
    let shown = this.taskVersions.get(taskId) ?? 0;
    for await (const change of this.watchCalls(options)) {
      const version = this.taskVersions.get(taskId) ?? 0;
      if (version !== shown) {
        shown = version;
        yield change;
      }
    }
  }

  public async *watchCallIn(
    { orgId, ...input }: WatchSpaceToolCallInput,
    options: WatchToolsOptions,
  ): AsyncGenerator<ToolCallChangeResponseDto> {
    const call = await this.callOf(input.callId);
    if (call !== null && (await this.tasks.spaceOf(call.orgId)) !== orgId) {
      throw notKept(input.callId);
    }
    yield* this.watchCall(input, options);
  }

  public async spaceOfCall(callId: string): Promise<string | null> {
    const call = await this.callOf(callId);
    if (call === null) {
      throw notKept(callId);
    }
    return this.tasks.spaceOf(call.orgId);
  }

  private async callOf(callId: string): Promise<ToolCallAggregate | null> {
    return this.live.get(callId)?.call ?? (await this.calls.getById(callId));
  }

  public async *watchCall(
    { callId, after }: WatchToolCallInput,
    { signal }: WatchToolsOptions,
  ): AsyncGenerator<ToolCallChangeResponseDto> {
    const left = leftOf(signal);
    let cursor = after;
    let shown = -1;
    for (;;) {
      const live = this.live.get(callId) ?? null;
      if (live === null) {
        yield await this.kept(callId, cursor);
        return;
      }
      const { call, log, version, isOver } = live;
      const woken = live.wake.promise;
      const lines = this.logs.after(log, cursor);
      cursor = log.next;
      if (version !== shown || lines.length > 0) {
        yield {
          call: version === shown ? null : this.detailOf(call),
          lines,
          dropped: log.dropped,
          next: log.next,
        };
        shown = version;
      }
      if (isOver) {
        return;
      }
      await Promise.race([woken, left]);
      if (signal?.aborted === true) {
        return;
      }
    }
  }

  private told({ caller }: ToolCallAggregate): void {
    if (caller.kind !== "person") {
      const { taskId } = caller;
      this.taskVersions.set(taskId, (this.taskVersions.get(taskId) ?? 0) + 1);
    }
    this.changes.publish(null);
  }

  private woken(live: LiveToolCall): void {
    const { wake } = live;
    live.wake = Promise.withResolvers<void>();
    wake.resolve();
  }

  private async kept(
    callId: string,
    cursor: number,
  ): Promise<ToolCallChangeResponseDto> {
    const call = await this.calls.getById(callId);
    if (call === null) {
      throw notKept(callId);
    }
    const { lines, dropped } = call.log;
    return {
      call: this.detailOf(call),
      lines: lines.filter(({ n }) => n >= cursor),
      dropped,
      next: dropped + lines.length,
    };
  }

  private detailOf(call: ToolCallAggregate): ToolCallDetailResponseDto {
    return {
      id: call.id,
      name: call.tool,
      level: this.catalog.levelOf(call.root),
      caller: call.caller,
      given: call.given,
      status: call.status,
      ending: call.ending,
      exitCode: call.exitCode,
      createdAt: call.createdAt.toISOString(),
      startedAt: call.startedAt?.toISOString() ?? null,
      endedAt: call.endedAt?.toISOString() ?? null,
      runsIn:
        call.runsIn === null ? null : this.catalog.shownFolder(call.runsIn),
      failure: call.failure,
      outputs: call.outputs,
    };
  }
}
