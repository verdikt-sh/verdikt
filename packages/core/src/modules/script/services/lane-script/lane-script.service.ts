import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  SCRIPT_DISK_PORT,
  type ScriptDiskPort,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import { ScriptWorktreeNotReadyException } from "@repo/core/modules/script/domain/script-run/script-run.exceptions";
import type { ScriptName } from "@repo/core/modules/script/domain/script-run/script-run.types";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import { WorktreeEnvironmentDomainService } from "@repo/core/modules/script/domain/services/worktree-environment/worktree-environment.domain-service";
import { LiveScriptService } from "@repo/core/modules/script/services/live-script/live-script.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  type LanePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

const TEARDOWN_TIMEOUT_MS = 5 * 60_000;
const TEARDOWN_MAX_BYTES = 64 * 1024;

interface LaneLaunch {
  stopped: boolean;
  ended: Promise<void>;
}

@Injectable()
export class LaneScriptService implements OnModuleInit {
  private readonly logger: LoggerPort;
  private readonly launches = new Map<string, LaneLaunch>();
  private readonly tearing = new Set<string>();
  private readonly closed = new Set<string>();

  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly tasks: TaskService,
    private readonly ports: PortService,
    private readonly trust: TrustService,
    private readonly processes: ProcessService,
    @Inject(SCRIPT_DISK_PORT) private readonly disk: ScriptDiskPort,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly environments: WorktreeEnvironmentDomainService,
    private readonly live: LiveScriptService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "script" });
  }

  public onModuleInit(): void {
    this.worktrees.tearsDownLanesWith((lane) => this.tornDown(lane));
  }

  public async launched(lane: LanePlace, repoId: string): Promise<void> {
    this.refuseClosed(lane.laneId);
    await (this.launches.get(lane.laneId)?.ended ??
      this.launchOf(lane, repoId));
    this.refuseClosed(lane.laneId);
  }

  public async close(laneIds: readonly string[]): Promise<boolean> {
    for (const laneId of laneIds) {
      this.closed.add(laneId);
    }
    const reaped = await Promise.all(
      laneIds.map((id) =>
        this.processes.reapOwner({ kind: "lane-worktree", id }),
      ),
    );
    return !reaped.flat().includes("unconfirmed");
  }

  public forget(laneId: string): void {
    this.launches.delete(laneId);
    this.closed.delete(laneId);
  }

  private refuseClosed(laneId: string): void {
    if (this.closed.has(laneId)) {
      throw new ScriptWorktreeNotReadyException(
        "the flow run of this lane is over",
        { metadata: { laneId } },
      );
    }
  }

  private launchOf(lane: LanePlace, repoId: string): Promise<void> {
    const launch: LaneLaunch = { stopped: false, ended: Promise.resolve() };
    this.launches.set(lane.laneId, launch);
    launch.ended = this.launch(lane, { repoId, launch }).catch(
      (error: unknown) => {
        if (this.launches.get(lane.laneId) === launch) {
          this.launches.delete(lane.laneId);
        }
        throw error;
      },
    );
    return launch.ended;
  }

  public async stopOf(taskId: string): Promise<void> {
    const lanes = await this.worktrees.lanesOfTask(taskId);
    await Promise.all(
      lanes
        .filter(({ laneId }) => !this.tearing.has(laneId))
        .map(({ laneId }) => this.ended(laneId, this.dropped(laneId))),
    );
  }

  private dropped(laneId: string): LaneLaunch | null {
    const launch = this.launches.get(laneId) ?? null;
    this.launches.delete(laneId);
    if (launch !== null) {
      launch.stopped = true;
    }
    return launch;
  }

  private async ended(
    laneId: string,
    launch: LaneLaunch | null,
  ): Promise<void> {
    await this.processes.reapOwner({ kind: "lane-worktree", id: laneId });
    await launch?.ended.catch(() => null);
  }

  private async launch(
    lane: LanePlace,
    { repoId, launch }: { repoId: string; launch: LaneLaunch },
  ): Promise<void> {
    const stopped = (): boolean =>
      launch.stopped || this.closed.has(lane.laneId);
    if ((await this.tasks.stateOf(lane.taskId)) === "off") {
      if (!stopped()) {
        this.dropped(lane.laneId);
      }
      return;
    }
    const command = await this.commandOf({ lane, script: "launch", repoId });
    if (command === null || stopped()) {
      return;
    }
    const started = await this.processes.start({
      owner: { kind: "lane-worktree", id: lane.laneId },
      ...command,
      afterExit: "keep",
    });
    this.live.started({
      id: started.id,
      taskId: lane.taskId,
      script: this.interpreters.pathOf("launch"),
    });
    if (stopped()) {
      await this.processes.reap(started.id);
    }
    const { error } = await started.exited.finally(() => {
      this.live.ended(started.id);
    });
    if (error !== null) {
      throw new Error(`The launch of the lane did not start: ${error}`);
    }
  }

  private async tornDown(lane: LanePlace): Promise<void> {
    this.tearing.add(lane.laneId);
    const launch = this.dropped(lane.laneId);
    try {
      await this.teardown(lane);
    } finally {
      await this.ended(lane.laneId, launch).finally(() =>
        this.tearing.delete(lane.laneId),
      );
    }
  }

  private async teardown(lane: LanePlace): Promise<void> {
    const place = await this.worktrees.repoPlaceOf(lane.taskId);
    const command =
      place === null
        ? null
        : await this.commandOf({
            lane,
            script: "teardown",
            repoId: place.repoId,
          });
    if (command !== null) {
      await this.processes.run({
        owner: { kind: "lane-worktree", id: lane.laneId },
        ...command,
        timeoutMs: TEARDOWN_TIMEOUT_MS,
        maxBytes: TEARDOWN_MAX_BYTES,
      });
    }
  }

  private async commandOf({
    lane,
    script,
    repoId,
  }: {
    lane: LanePlace;
    script: ScriptName;
    repoId: string;
  }): Promise<{
    command: string;
    args: string[];
    cwd: string;
    env: Record<string, string>;
  } | null> {
    const path = this.interpreters.pathOf(script);
    const file = await this.disk.read({ worktree: lane.path, path });
    if (file.kind !== "found") {
      return null;
    }
    const repo = await this.repos.get(repoId);
    const { trusted } = await this.trust.check({
      root: repo.root,
      script,
      content: file.content,
    });
    if (trusted === null) {
      this.logger.info("a lane's script waits for trust and does not run", {
        laneId: lane.laneId,
        script,
      });
      return null;
    }
    const range = await this.ports.claimLane(lane.laneId);
    return {
      ...this.interpreters.interpreterOf({ content: trusted.content, path }),
      cwd: lane.path,
      env: this.environments.environmentOf(range),
    };
  }
}
