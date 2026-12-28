import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RunFlowAgainCommand } from "@repo/core/modules/flow/commands/run-flow-again/run-flow-again.command";
import {
  FlowService,
  type StepTarget,
} from "@repo/core/modules/flow/flow.service";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";

@CommandHandler(RunFlowAgainCommand)
@Injectable()
export class RunFlowAgainCommandHandler implements ICommandHandler<RunFlowAgainCommand> {
  public constructor(
    private readonly flows: FlowService,
    private readonly again: FlowRunAgainService,
  ) {}

  public async execute({
    props: { runId, from, ab, withoutTools, askToolsOf },
  }: RunFlowAgainCommand): Promise<StepTarget | null> {
    const run = await this.again.earlier(runId);
    const launch = await this.flows.expandAgain(
      await this.again.expandOf(run, { from, goal: ab?.goal ?? null }),
    );
    return this.again.started(run, {
      launch,
      ab,
      withoutTools,
      askToolsOf,
    });
  }
}
