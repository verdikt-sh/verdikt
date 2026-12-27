import { Inject, Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowAskClosedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-closed.event";
import { FlowAskOpenedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-opened.event";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import {
  CONFIRM_CHOICES,
  FlowRunNoticeService,
  plainVariant,
} from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import type { OpenAskView } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import type { StepRunInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";
import {
  type OpenFlowQuestion,
  type ToolFlowCaller,
  ToolService,
} from "@repo/core/modules/tool/tool.service";

type QuestionEvent = ToolQuestionOpenedEvent | ToolQuestionClosedEvent;

export type ToolRelayOutcome = "answered" | "closed" | "unknown-choice";

@EventsHandler(ToolQuestionOpenedEvent, ToolQuestionClosedEvent)
@Injectable()
export class FlowToolAskService implements IEventHandler<QuestionEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly notice: FlowRunNoticeService,
    private readonly tools: ToolService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async handle(event: QuestionEvent): Promise<void> {
    const { caller, questionId } = event.props;
    if (caller.kind !== "flow") {
      return;
    }
    try {
      const run = await this.runs.getById(caller.runId);
      if (run === null) {
        return;
      }
      this.notice.viewChanged(run);
      this.announce(run, { caller, questionId });
    } catch (error) {
      this.logger.error("the question of a tool step could not be shown", {
        runId: caller.runId,
        seq: caller.stepSeq,
        err: error,
      });
    }
  }

  public asksOf(taskId: string): OpenAskView[] {
    return this.confirms()
      .filter(({ caller }) => caller.taskId === taskId)
      .map(({ caller: { runId, stepSeq }, request }) => ({
        askId: StepRunEntity.idOf(runId, stepSeq),
        question: request,
      }));
  }

  public async relayed(
    { runId, seq }: StepRunInput,
    choice: string,
  ): Promise<ToolRelayOutcome> {
    const question = this.confirms().find(
      ({ caller }) => caller.runId === runId && caller.stepSeq === seq,
    );
    if (question === undefined) {
      return "closed";
    }
    const [approve, reject] = CONFIRM_CHOICES;
    if (choice !== approve && choice !== reject) {
      return "unknown-choice";
    }
    const { outcome } = await this.tools.answer({
      questionId: question.questionId,
      answer: choice === approve ? "yes" : "no",
      keepWhileEditing: false,
      secret: null,
    });
    return outcome === "done" || outcome === "denied" ? "answered" : "closed";
  }

  private confirms(): OpenFlowQuestion[] {
    return this.tools.flowQuestions().filter(({ kind }) => kind === "confirm");
  }

  private announce(
    run: FlowRunAggregate,
    {
      caller: { runId, taskId, stepSeq: seq, flow },
      questionId,
    }: { caller: ToolFlowCaller; questionId: string },
  ): void {
    const step = run.path().snapshotStep(seq);
    const notify = step?.kind === "tool" ? step.notify : null;
    if (step === null || notify === null) {
      return;
    }
    const askId = StepRunEntity.idOf(runId, seq);
    const open =
      this.confirms().find((one) => one.questionId === questionId) ?? null;
    if (open === null) {
      this.events.publish(new FlowAskClosedEvent({ runId, seq, askId }));
      return;
    }
    const { script, secrets } = notify;
    this.events.publish(
      new FlowAskOpenedEvent({
        runId,
        taskId,
        seq,
        askId,
        flow,
        script,
        secrets,
        input: {
          ask: "confirm",
          question: open.request,
          variants: CONFIRM_CHOICES.map(plainVariant),
          flow,
          run: runId,
          step: step.id,
          with: notify.with,
        },
      }),
    );
  }
}
