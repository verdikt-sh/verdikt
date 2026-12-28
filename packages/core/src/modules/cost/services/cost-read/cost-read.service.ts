import { Injectable } from "@nestjs/common";
import type { TaskCost } from "@repo/core/modules/cost/domain/cost-amount/cost-amount.types";
import type { CostLine } from "@repo/core/modules/cost/domain/cost-line/cost-line.types";
import { CostAmountDomainService } from "@repo/core/modules/cost/domain/services/cost-amount/cost-amount.domain-service";
import { CostWordingDomainService } from "@repo/core/modules/cost/domain/services/cost-wording/cost-wording.domain-service";
import { CostLineService } from "@repo/core/modules/cost/services/cost-line/cost-line.service";
import { CostReaderService } from "@repo/core/modules/cost/services/cost-reader/cost-reader.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { TaskService } from "@repo/core/modules/task/task.service";

@Injectable()
export class CostReadService {
  public constructor(
    private readonly readers: CostReaderService,
    private readonly source: CostLineService,
    private readonly amounts: CostAmountDomainService,
    private readonly wording: CostWordingDomainService,
    private readonly tasks: TaskService,
    private readonly flows: FlowService,
  ) {}

  public async ofTask(taskId: string): Promise<TaskCost | null> {
    const task = (await this.tasks.factsOf([taskId])).get(taskId) ?? null;
    const lines = await this.source.read({
      reader: await this.readers.ofTask(),
      taskId,
      period: null,
      dayOf: null,
    });
    const isWorkedOn = task !== null && (task.mine || task.listed);
    if (!isWorkedOn && lines.length === 0) {
      return null;
    }
    const title = this.wording.taskTitle(task?.title ?? null);
    const amountOf = (some: readonly CostLine[]) =>
      this.amounts.of(some, () => title);
    const played = lines.flatMap(({ step, ...line }) =>
      step === null ? [] : [{ ...line, step }],
    );
    const runs = Map.groupBy(played, ({ step }) => step.runId);
    const steps = Map.groupBy(played, ({ step: { runId, seq, attempt } }) =>
      [runId, seq, attempt].join(":"),
    );
    const parents =
      runs.size === 0 ? null : await this.flows.childRunsOf(taskId);
    return {
      total: amountOf(lines),
      runs: [...runs].map(([runId, some]) => ({
        runId,
        parent: parents?.get(runId) ?? null,
        amount: amountOf(some),
      })),
      steps: [...steps.values()].flatMap((some) =>
        some.slice(0, 1).map(({ step: { runId, seq, attempt } }) => ({
          runId,
          seq,
          attempt,
          amount: amountOf(some),
        })),
      ),
      sessions: [...Map.groupBy(lines, ({ sessionId }) => sessionId)].map(
        ([sessionId, some]) => ({ sessionId, amount: amountOf(some) }),
      ),
    };
  }
}
