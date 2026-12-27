import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  ToolTrust,
  ToolTrustRules,
  TrustYes,
} from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import {
  FlowToolTrustDomainService,
  type FlowWithTrust,
} from "@repo/core/modules/flow/domain/services/flow-tool-trust/flow-tool-trust.domain-service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type OfferedTool,
  ToolService,
} from "@repo/core/modules/tool/tool.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export type CodeCame = (folder: string) => Promise<void>;

export interface TaskFolder {
  taskId: string;
  folder: string;
}

@Injectable()
export class FlowToolCheckService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly tools: ToolService,
    private readonly trust: TrustService,
    private readonly worktrees: WorktreeService,
    private readonly rules: FlowToolTrustDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async beforeUse({ taskId, folder }: TaskFolder): Promise<void> {
    try {
      for (const run of await this.runs.ofTasks([taskId])) {
        if (run.parent() === null) {
          await this.compared(run, folder);
          await this.runs.saveSnapshot(run);
        }
      }
    } catch (error) {
      this.notCompared(taskId, error);
    }
  }

  public async beforeSave(run: FlowRunAggregate): Promise<void> {
    try {
      const place = await this.worktrees.placeOf(run.taskId);
      if (place !== null) {
        await this.compared(run, place.path);
      }
    } catch (error) {
      this.notCompared(run.taskId, error);
    }
  }

  public async codeCame(run: FlowRunAggregate): Promise<void> {
    const place = await this.worktrees.placeOf(run.taskId);
    if (place !== null && this.isCompared(run)) {
      await this.comparedAgain(run, place.path);
    }
  }

  public async codeComes(taskId: string): Promise<CodeCame> {
    const runs = (await this.runs.ofTasks([taskId])).filter(
      (run) => run.parent() === null && this.isCompared(run),
    );
    const checked = runs.map((run) => ({ run, snapshot: run.snapshot }));
    for (const run of runs) {
      run.toolsCompared(this.rules.unchecked(run));
      await this.runs.saveSnapshot(run);
    }
    return async (folder) => {
      for (const { run, snapshot } of checked) {
        run.toolsCompared(snapshot);
        await this.comparedAgain(run, folder);
      }
    };
  }

  public async rulesOf(
    run: FlowRunAggregate | null,
    tool: string,
  ): Promise<ToolTrustRules> {
    const trust = run === null ? null : await this.trustOf(run);
    const rules = this.rules.rulesOf(trust, tool);
    return trust === null ||
      !rules.flowTrusts ||
      (await this.areKept(trust.yeses))
      ? rules
      : this.rules.rulesOf(null, tool);
  }

  private isCompared(run: FlowRunAggregate): boolean {
    const trusting = this.rules.trustsIn(run);
    return (
      trusting.length > 0 && trusting.every(({ trust }) => trust.asks !== null)
    );
  }

  private async comparedAgain(
    run: FlowRunAggregate,
    folder: string,
  ): Promise<void> {
    try {
      await this.compared(run, folder);
    } catch (error) {
      run.toolsCompared(this.rules.unchecked(run));
      this.notCompared(run.taskId, error);
    }
    await this.runs.saveSnapshot(run);
  }

  private async compared(run: FlowRunAggregate, folder: string): Promise<void> {
    const { ref, snapshot } = run;
    const trusting = this.rules.trustsIn(run);
    if (trusting.length === 0) {
      return;
    }
    const tools = await this.tools.projectAt({ root: folder, commit: null });
    const accepted = (
      await Promise.all(trusting.map((one) => this.acceptedOf(one, { tools })))
    ).flat();
    run.toolsCompared(
      this.rules.compared(
        { ref, snapshot },
        {
          tools,
          yesOf: (played, { name }) =>
            accepted.find(
              ({ script }) => script === this.rules.toolKeyOf(played, name),
            ) ?? null,
        },
      ),
    );
  }

  private async acceptedOf(
    { ref, trust }: FlowWithTrust,
    { tools }: { tools: readonly OfferedTool[] },
  ): Promise<TrustYes[]> {
    const { root } = trust;
    const scripts = tools.map((tool) => ({
      root,
      script: this.rules.toolKeyOf(ref, tool.name),
      fingerprint: this.trust.fingerprintOf(this.rules.versionOf(tool)),
    }));
    const states = await this.trust.statesOf({ root, scripts });
    return scripts.filter(({ script }) => states.get(script) === "trusted");
  }

  private async trustOf(run: FlowRunAggregate): Promise<ToolTrust | null> {
    const above = run.parent();
    if (above === null) {
      return run.snapshot.toolTrust;
    }
    const parent = await this.runs.getById(above.runId);
    const step = parent?.path().snapshotStep(above.seq) ?? null;
    return step?.kind === "flow" ? step.flow.toolTrust : null;
  }

  private async areKept(yeses: readonly TrustYes[]): Promise<boolean> {
    const byRoot = [...Map.groupBy(yeses, ({ root }) => root)];
    const kept = await Promise.all(
      byRoot.map(async ([root, scripts]) => {
        const states = await this.trust.statesOf({ root, scripts });
        return [...states.values()].every((state) => state === "trusted");
      }),
    );
    return kept.every(Boolean);
  }

  private notCompared(taskId: string, error: unknown): void {
    this.logger.warn(
      "the tools of a worktree were not compared: its run asks about each",
      { taskId, err: error },
    );
  }
}
