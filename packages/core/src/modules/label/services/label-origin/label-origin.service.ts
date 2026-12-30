import { Injectable, type OnModuleInit } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowLabelsFoundEvent } from "@repo/core/modules/flow/domain/flow-run/flow-labels-found.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { LabelNotYoursException } from "@repo/core/modules/label/domain/label-set/label-set.exceptions";
import type {
  LabelAuthor,
  LabelChange,
} from "@repo/core/modules/label/domain/label-set/label-set.types";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";
import { LabelReadService } from "@repo/core/modules/label/services/label-read/label-read.service";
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
export class LabelOriginService
  implements OnModuleInit, IEventHandler<FlowLabelsFoundEvent>
{
  private readonly logger: LoggerPort;

  public constructor(
    private readonly edits: LabelEditService,
    private readonly sessions: SessionService,
    private readonly flows: FlowService,
    private readonly reads: LabelReadService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "label" });
  }

  public onModuleInit(): void {
    this.flows.readTaskLabelsWith(async (taskId) => {
      const shown = await this.reads.shownOn([taskId]);
      return shown.get(taskId) ?? [];
    });
    this.sessions.answerHooksWith({
      label: (actor, text) => this.labelled(actor, text),
    });
  }

  public async handle({ props }: FlowLabelsFoundEvent): Promise<void> {
    const { taskId, runId, flow } = props;
    for (const { step, ...label } of props.labels) {
      try {
        await this.edits.set({
          taskId,
          set: [label],
          remove: [],
          author: {
            origin: step === null ? "flow" : "step",
            name: step ?? flow,
          },
        });
      } catch (error) {
        if (error instanceof LabelNotYoursException) {
          return;
        }
        this.logger.warn("a label of a run was not written", {
          runId,
          step,
          err: error,
        });
      }
    }
  }

  public async setAs(
    actor: CommandActor | null,
    change: LabelChange & { taskId: string },
  ): Promise<Label[]> {
    return this.edits.set({ ...change, author: await this.authorOf(actor) });
  }

  private async authorOf(actor: CommandActor | null): Promise<LabelAuthor> {
    if (actor === null) {
      return { origin: "hand", name: null };
    }
    if (actor.kind === "step") {
      const run = await this.flows.standingOf(actor.runId);
      return { origin: "flow", name: run?.flowName ?? "" };
    }
    const callers = await this.sessions.callersOf([actor.sessionId]);
    const caller = callers.get(actor.sessionId);
    return { origin: "agent", name: caller?.agent ?? "" };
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
      const replaced = await this.setAs(actor, {
        taskId: actor.taskId,
        set: [read.label],
        remove: [],
      });
      const before = replaced.map((label) => ` It was ${labelText(label)}.`);
      return {
        passed: true,
        text: `Task labelled ${labelText(read.label)}.${before.join("")}`,
      };
    } catch (error) {
      if (error instanceof LabelNotYoursException) {
        return { passed: false, text: LABEL_NOT_YOURS };
      }
      throw error;
    }
  }
}
