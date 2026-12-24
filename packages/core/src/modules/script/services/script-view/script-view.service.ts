import { Inject, Injectable } from "@nestjs/common";
import { PortService } from "@repo/core/modules/port/port.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  SCRIPT_DISK_PORT,
  type ScriptDiskPort,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import {
  SCRIPT_RUN_REPOSITORY,
  type ScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/script-run/script-run.repository.port";
import {
  type ScriptRunAggregate,
  scriptRunIdOf,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptWorktreeNotReadyException } from "@repo/core/modules/script/domain/script-run/script-run.exceptions";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import type {
  ScriptRunChangeResponseDto,
  ScriptRunEndResponseDto,
  ScriptRunResponseDto,
  ScriptRunStateResponseDto,
  TrustQuestionResponseDto,
} from "@repo/core/modules/script/mappers/script-run.response.dto";
import type { ScriptName } from "@repo/core/modules/script/script.config";
import {
  type LiveRunStatus,
  ScriptWatchService,
} from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface WatchScriptRunInput {
  taskId: string;
  script: ScriptName;
  after: number;
}

function lineCountOf(content: string): number {
  if (content === "") {
    return 0;
  }
  const lines = content.split("\n").length;
  return content.endsWith("\n") ? lines - 1 : lines;
}

@Injectable()
export class ScriptViewService {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly ports: PortService,
    private readonly trust: TrustService,
    @Inject(SCRIPT_DISK_PORT) private readonly disk: ScriptDiskPort,
    @Inject(SCRIPT_RUN_REPOSITORY)
    private readonly runs: ScriptRunRepositoryPort,
    private readonly watch: ScriptWatchService,
    private readonly interpreters: ScriptInterpreterDomainService,
  ) {}

  public async view(
    taskId: string,
    script: ScriptName,
  ): Promise<ScriptRunResponseDto> {
    const place = await this.placeOf(taskId);
    const [repo, port] = await Promise.all([
      place.repoId === null ? null : this.repos.get(place.repoId),
      this.ports.find(taskId),
    ]);
    const head = {
      taskId,
      script,
      repoName: repo?.name ?? this.disk.shown(place.path),
      worktree: this.disk.shown(place.path),
      file: this.interpreters.pathOf(script),
      port: port?.base ?? null,
    };
    const key = scriptRunIdOf(taskId, script);
    const live = this.watch.lines(key, 0);
    if (live !== null) {
      return {
        ...head,
        state: await this.liveStateOf(key, live.status),
        lines: live.lines,
        dropped: live.dropped,
        next: live.next,
      };
    }
    const run = await this.knownRunOf(key);
    const log = run?.log ?? { lines: [], dropped: 0 };
    return {
      ...head,
      state: await this.stateOf({ run, place, root: repo?.root ?? place.path }),
      lines: log.lines,
      dropped: log.dropped,
      next: log.dropped + log.lines.length,
    };
  }

  public async *watchRun({
    taskId,
    script,
    after,
  }: WatchScriptRunInput): AsyncGenerator<ScriptRunChangeResponseDto> {
    const key = scriptRunIdOf(taskId, script);
    let cursor = after;
    let shown: string | null = null;
    for (;;) {
      const changed = this.watch.changed(key);
      const live = this.watch.lines(key, cursor);
      if (live === null) {
        const last = await this.view(taskId, script);
        yield {
          state: last.state,
          port: last.port,
          lines: last.lines.filter((line) => line.n >= cursor),
          dropped: last.dropped,
          next: last.next,
        };
        return;
      }
      const statusChanged = live.status !== shown;
      shown = live.status;
      cursor = live.next;
      const state = statusChanged
        ? await this.liveStateOf(key, live.status)
        : null;
      if (state !== null || live.lines.length > 0) {
        const port = state === null ? null : await this.ports.find(taskId);
        yield {
          state,
          port: port?.base ?? null,
          lines: live.lines,
          dropped: live.dropped,
          next: live.next,
        };
      }
      await changed;
    }
  }

  public async placeOf(taskId: string): Promise<WorktreePlace> {
    const place = await this.worktrees.placeOf(taskId);
    if (place === null) {
      throw new ScriptWorktreeNotReadyException(
        "the worktree of this task is not ready",
        { metadata: { taskId } },
      );
    }
    return place;
  }

  public async knownRunOf(key: string): Promise<ScriptRunAggregate | null> {
    return this.watch.unwrittenOf(key) ?? (await this.runs.getById(key));
  }

  private async liveStateOf(
    key: string,
    status: LiveRunStatus,
  ): Promise<ScriptRunStateResponseDto> {
    const run = status === "running" ? await this.knownRunOf(key) : null;
    return {
      status,
      question: null,
      runningSince: run?.startedAt?.toISOString() ?? null,
      end: null,
    };
  }

  private async stateOf({
    run,
    place,
    root,
  }: {
    run: ScriptRunAggregate | null;
    place: WorktreePlace;
    root: string;
  }): Promise<ScriptRunStateResponseDto> {
    if (run === null) {
      return { status: "idle", question: null, runningSince: null, end: null };
    }
    const question =
      run.status === "waiting"
        ? await this.questionOf({ place, root, script: run.script })
        : null;
    return {
      status: run.status,
      question,
      runningSince: null,
      end: this.endOf(run),
    };
  }

  private endOf(run: ScriptRunAggregate): ScriptRunEndResponseDto | null {
    if (run.status !== "passed" && run.status !== "failed") {
      return null;
    }
    return {
      failure: run.failure,
      exitCode: run.exitCode,
      signal: run.signal,
      startedAt: run.startedAt?.toISOString() ?? null,
      endedAt: run.endedAt?.toISOString() ?? null,
      pathSeen: run.pathSeen,
    };
  }

  private async questionOf({
    place,
    root,
    script,
  }: {
    place: WorktreePlace;
    root: string;
    script: ScriptName;
  }): Promise<TrustQuestionResponseDto | null> {
    const file = await this.disk.read({
      worktree: place.path,
      path: this.interpreters.pathOf(script),
    });
    if (file.kind !== "found") {
      return null;
    }
    const { question } = await this.trust.check({
      root,
      script,
      content: file.content,
    });
    return question === null
      ? null
      : {
          kind: question.kind,
          fingerprint: question.fingerprint,
          lineCount: lineCountOf(question.content),
          content: question.content,
          diff: question.diff,
        };
  }
}
