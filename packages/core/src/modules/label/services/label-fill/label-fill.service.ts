import { Injectable, type OnModuleInit } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowLabelsFoundEvent } from "@repo/core/modules/flow/domain/flow-run/flow-labels-found.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  LabelKeptException,
  LabelNotYoursException,
} from "@repo/core/modules/label/domain/label-set/label-set.exceptions";
import type { LabelSource } from "@repo/core/modules/label/domain/label-set/label-set.types";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { LabelVerdict } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import {
  type CommandActor,
  SessionService,
} from "@repo/core/modules/session/session.service";
import {
  type Label,
  LABEL_REFUSALS,
  labelText,
  readLabel,
} from "@repo/sdk/label";

export const LABEL_NOT_YOURS =
  "This task is a colleague's: only they can change its labels.";

@EventsHandler(FlowLabelsFoundEvent)
@Injectable()
export class LabelFillService
  implements OnModuleInit, IEventHandler<FlowLabelsFoundEvent>
{
  private readonly logger: LoggerPort;

  public constructor(
    private readonly edits: LabelEditService,
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "label" });
  }

  public onModuleInit(): void {
    this.sessions.answerHooksWith({
      label: (actor, text) => this.labelled(actor, text),
    });
  }

  public async handle({ props }: FlowLabelsFoundEvent): Promise<void> {
    const { taskId, runId, flow } = props;
    for (const { step, again, ...label } of props.labels) {
      try {
        await this.edits.fillIn({
          taskId,
          runId,
          again,
          labels: [label],
          origin: step === null ? "flow" : "step",
          name: step ?? flow,
        });
      } catch (error) {
        this.logger.warn("a label of a run was not written", {
          runId,
          step,
          err: error,
        });
      }
    }
  }

  public async fillAs(
    actor: CommandActor,
    { taskId, labels }: { taskId: string; labels: readonly Label[] },
  ): Promise<void> {
    const { filled, kept } = await this.edits.fillIn({
      taskId,
      again: false,
      labels,
      ...(await this.sourceOf(actor)),
    });
    if (kept.length > 0) {
      throw new LabelKeptException(
        `This task is already ${kept.map(labelText).join(", ")}.`,
      );
    }
    if (filled.length < labels.length) {
      throw new LabelNotYoursException(LABEL_NOT_YOURS);
    }
  }

  private async sourceOf(actor: CommandActor): Promise<LabelSource> {
    if (actor.kind === "step") {
      const run = await this.flows.standingOf(actor.runId);
      return {
        origin: "flow",
        name: run?.flowName ?? "",
        runId: actor.runId,
      };
    }
    const caller = await this.sessions.callerOf(actor.sessionId);
    return { origin: "agent", name: caller?.agent ?? "", runId: null };
  }

  private async labelled(
    actor: CommandActor,
    text: string,
  ): Promise<LabelVerdict> {
    const read = readLabel(text);
    if (read.kind === "refused") {
      return { passed: false, text: LABEL_REFUSALS[read.reason] };
    }
    try {
      await this.fillAs(actor, { taskId: actor.taskId, labels: [read.label] });
    } catch (error) {
      if (
        error instanceof LabelKeptException ||
        error instanceof LabelNotYoursException
      ) {
        return { passed: false, text: error.message };
      }
      throw error;
    }
    return { passed: true, text: `Task labelled ${labelText(read.label)}.` };
  }
}
