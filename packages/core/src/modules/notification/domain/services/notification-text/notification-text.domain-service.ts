import { Injectable } from "@nestjs/common";
import { plainTextOf } from "@repo/core/libs/text/markdown-text";
import { cutOnWord, onOneLine } from "@repo/core/libs/text/short-text";
import type { InterruptionCause } from "@repo/core/modules/flow/domain/flow-run/flow-run-interrupted.event";
import type { Notification } from "@repo/core/modules/notification/domain/notification/notification.types";
import type { SessionExit } from "@repo/core/modules/session/domain/session/session.types";

const STEP_FAILED_ID = "step-failed:";
const STEP_HELD_ID = "step-held:";
const RUN_INTERRUPTED_ID = "run-interrupted:";

export const NOTIFICATION_BODY_LIMIT = 180;

export const REPLY_WITHOUT_MESSAGE =
  "The agent finished its reply without a message.";

export const REQUEST_WITHOUT_DETAIL = "Open the session to answer it.";

export const STEP_WITHOUT_DETAIL = "Open the step to answer it.";

export const ANSWER_NOT_TAKEN = "Open Verdikt to answer.";

export interface ReplyFinishedText {
  id: string;
  taskId: string;
  sessionId: string;
  task: string;
  session: string;
  variant: string | null;
  lastMessage: string | null;
  sound: boolean;
}

export interface InputNeededText {
  id: string;
  taskId: string;
  sessionId: string;
  task: string;
  session: string;
  variant: string | null;
  ask: "permission" | "answer";
  request: string;
  sound: boolean;
}

export interface AnswerNotTakenText {
  notification: Notification;
  tool: string;
  reason: string | null;
}

export interface StepText {
  taskId: string;
  runId: string;
  seq: number;
  task: string;
  flow: string;
  trail: readonly string[];
  sound: boolean;
}

export interface StepSuspendedText extends StepText {
  waitsFor: "answer" | "approval" | "permission";
  text: string;
}

export interface BudgetReachedText extends StepText {
  label: string;
}

export interface StepFailedText extends StepText {
  step: string;
  item: string | null;
  failure: string | null;
  limit: { max: number; target: string } | null;
}

export interface StepHeldText extends StepText {
  step: string;
  missing: readonly string[];
}

export interface RunInterruptedText extends StepText {
  step: string;
  cause: InterruptionCause;
}

export interface AgentFailedText {
  taskId: string;
  sessionId: string;
  task: string;
  session: string;
  variant: string | null;
  exit: SessionExit | null;
  signInCommand: string | null;
  sound: boolean;
}

export interface RunEndedText extends StepText {
  status: "success" | "failed";
  at: Date;
}

const STEP_WAITS: Readonly<Record<StepSuspendedText["waitsFor"], string>> = {
  answer: "Has a question",
  approval: "Needs your approval",
  permission: "Needs your permission",
};

const NAMES = new Intl.ListFormat("en", { type: "conjunction" });

const INTERRUPTIONS: Readonly<Record<InterruptionCause, string>> = {
  quit: "Verdikt quit while this step worked. Open it to go on.",
  "turned-off":
    "Its task was turned off while this step worked. Open it to go on.",
};

const REPLY_FAILED = "An error ended its reply. Open the session to go on.";

export const STEP_FAILED_WITHOUT_REASON =
  "The run waits for you to rerun, skip or stop it.";

export interface CommentText {
  commentId: string;
  threadId: string;
  orgId: string;
  taskId: string;
  memberTask: boolean;
  path: string;
  task: string;
  author: string;
  isReply: boolean;
  body: string;
  sound: boolean;
}

export interface StorageText {
  orgId: string;
  organisation: string;
  subject: string;
  title: string;
  deadline: string | null;
  consequence: string;
  since: string;
  sound: boolean;
}

function replyFailureOf(signInCommand: string | null): string {
  return signInCommand === null
    ? REPLY_FAILED
    : `Type ${signInCommand} in its session, then send a message to go on. The agent is signed out.`;
}

function startOf(flat: string): string {
  return cutOnWord(flat, NOTIFICATION_BODY_LIMIT);
}

function sameName(a: string, b: string): boolean {
  return (
    a.trim().localeCompare(b.trim(), undefined, { sensitivity: "accent" }) === 0
  );
}

function inTask(task: string): string {
  return task.trim() === "" ? "" : `in ${task.trim()}`;
}

function whatHappens({
  happens,
  task,
  session,
}: {
  happens: string;
  task: string;
  session: string;
}): string {
  return sameName(task, session) || inTask(task) === ""
    ? happens
    : `${happens} · ${inTask(task)}`;
}

function naming(happens: string, played: string | null): string {
  return played === null ? happens : `${happens} · ${onOneLine(played)}`;
}

function documentOf(path: string): string {
  return path.split("/").findLast((part) => part !== "") ?? path;
}

@Injectable()
export class NotificationTextDomainService {
  public replyFinished(text: ReplyFinishedText): Notification {
    const body = startOf(
      plainTextOf(text.lastMessage ?? "", NOTIFICATION_BODY_LIMIT),
    );
    return {
      id: text.id,
      kind: "reply-finished",
      title: text.session,
      subtitle: whatHappens({
        happens: naming("Finished", text.variant),
        task: text.task,
        session: text.session,
      }),
      body: body === "" ? REPLY_WITHOUT_MESSAGE : body,
      target: {
        kind: "session",
        taskId: text.taskId,
        sessionId: text.sessionId,
      },
      sound: text.sound,
    };
  }

  public inputNeeded(text: InputNeededText): Notification {
    const body = startOf(
      text.ask === "permission"
        ? onOneLine(text.request)
        : plainTextOf(text.request, NOTIFICATION_BODY_LIMIT),
    );
    return {
      id: text.id,
      kind: "needs-you",
      title: text.session,
      subtitle: whatHappens({
        happens: naming(
          text.ask === "permission"
            ? "Needs your permission"
            : "Has a question",
          text.variant,
        ),
        task: text.task,
        session: text.session,
      }),
      body: body === "" ? REQUEST_WITHOUT_DETAIL : body,
      target: {
        kind: "session",
        taskId: text.taskId,
        sessionId: text.sessionId,
      },
      sound: text.sound,
    };
  }

  public sample(id: string): Notification {
    return {
      id: `test:${id}`,
      kind: "needs-you",
      title: "Verdikt",
      subtitle: "Test · Needs your approval",
      body: "This is a test. Answer it to see your answer in Verdikt.",
      target: { kind: "step", taskId: id, runId: id, seq: 0 },
      sound: false,
    };
  }

  public answerNotTaken({
    notification,
    tool,
    reason,
  }: AnswerNotTakenText): Notification {
    return {
      ...notification,
      id: `${notification.id}:not-taken`,
      kind: "needs-you",
      subtitle: `Your answer through ${onOneLine(tool)} was not taken`,
      body: startOf(onOneLine(reason ?? ANSWER_NOT_TAKEN)),
    };
  }

  public suspendedId({ runId, seq }: Pick<StepText, "runId" | "seq">): string {
    return `needs-you:${runId}:${seq}`;
  }

  public stepSuspended(text: StepSuspendedText): Notification {
    const flow = titleOf(text);
    const body = startOf(
      text.waitsFor === "answer"
        ? plainTextOf(text.text, NOTIFICATION_BODY_LIMIT)
        : onOneLine(text.text),
    );
    return {
      id: this.suspendedId(text),
      kind: "needs-you",
      title: flow,
      subtitle: whatHappens({
        happens: STEP_WAITS[text.waitsFor],
        task: text.task,
        session: flow,
      }),
      body: body === "" ? STEP_WITHOUT_DETAIL : body,
      target: stepTargetOf(text),
      sound: text.sound,
    };
  }

  public commandAskedId(
    step: Pick<StepText, "runId" | "seq">,
    questionId: string,
  ): string {
    return `${this.suspendedId(step)}:${questionId}`;
  }

  public budgetReached(text: BudgetReachedText): Notification {
    const flow = titleOf(text);
    return {
      id: `budget:${text.runId}:${text.seq}`,
      kind: "needs-you",
      title: flow,
      subtitle: whatHappens({
        happens: naming("Budget reached", text.label),
        task: text.task,
        session: flow,
      }),
      body: "This variant stopped at its budget. The run went on.",
      target: stepTargetOf(text),
      sound: text.sound,
    };
  }

  public stepFailed(text: StepFailedText): Notification {
    const flow = titleOf(text);
    const { limit } = text;
    const failure =
      limit === null ? onOneLine(text.failure ?? "") : limitOf(limit);
    return {
      id: `${STEP_FAILED_ID}${text.runId}:${text.seq}`,
      kind: limit === null ? "step-failed" : "needs-you",
      title: flow,
      subtitle: whatHappens({
        happens: naming(
          `${limit === null ? "Failed" : "Needs you"} · ${onOneLine(text.step)}`,
          text.trail.length > 0 ? null : text.item,
        ),
        task: text.task,
        session: flow,
      }),
      body: failure === "" ? STEP_FAILED_WITHOUT_REASON : startOf(failure),
      target: stepTargetOf(text),
      sound: text.sound,
    };
  }

  public stepHeld(text: StepHeldText): Notification {
    const flow = titleOf(text);
    const names = NAMES.format(text.missing.map(onOneLine));
    return {
      id: `${STEP_HELD_ID}${text.runId}:${text.seq}`,
      kind: "needs-you",
      title: flow,
      subtitle: whatHappens({
        happens: `Needs you · ${onOneLine(text.step)}`,
        task: text.task,
        session: flow,
      }),
      body: startOf(
        `It ended without ${names}. Enter ${text.missing.length === 1 ? "the value" : "the values"} to go on.`,
      ),
      target: stepTargetOf(text),
      sound: text.sound,
    };
  }

  public runInterrupted(text: RunInterruptedText): Notification {
    const flow = titleOf(text);
    return {
      id: `${RUN_INTERRUPTED_ID}${text.runId}`,
      kind: "step-failed",
      title: flow,
      subtitle: whatHappens({
        happens: `Stopped · ${onOneLine(text.step)}`,
        task: text.task,
        session: flow,
      }),
      body: INTERRUPTIONS[text.cause],
      target: stepTargetOf(text),
      sound: text.sound,
    };
  }

  public agentFailedId(sessionId: string): string {
    return `agent-failed:${sessionId}`;
  }

  public agentFailed(text: AgentFailedText): Notification {
    const { taskId, sessionId, task, session, exit, signInCommand } = text;
    return {
      id: this.agentFailedId(sessionId),
      kind: "step-failed",
      title: session,
      subtitle: whatHappens({
        happens: naming("Failed", text.variant),
        task,
        session,
      }),
      body: exit === null ? replyFailureOf(signInCommand) : crashOf(exit),
      target: { kind: "session", taskId, sessionId },
      sound: text.sound,
    };
  }

  public runEnded(text: RunEndedText): Notification {
    const flow = titleOf(text);
    const finished = text.status === "success";
    return {
      id: `run-ended:${text.runId}:${String(text.at.getTime())}`,
      kind: finished ? "reply-finished" : "needs-you",
      title: flow,
      subtitle: whatHappens({
        happens: finished ? "Finished" : "Failed",
        task: text.task,
        session: flow,
      }),
      body: finished ? "The run finished." : "The run ended failed.",
      target: stepTargetOf(text),
      sound: text.sound,
    };
  }

  public storage(text: StorageText): Notification {
    return {
      id: `storage:${text.orgId}:${text.subject}:${text.since}`,
      kind: "storage",
      title: text.title,
      subtitle: text.organisation,
      body:
        text.deadline === null
          ? text.consequence
          : `At this pace, ${text.deadline}. ${text.consequence}`,
      target: { kind: "storage", orgId: text.orgId },
      sound: text.sound,
    };
  }

  public comment(text: CommentText): Notification {
    const verb = text.isReply ? "replied on" : "commented on";
    return {
      id: `comment:${text.commentId}`,
      kind: "comment",
      title: `${text.author} ${verb} ${documentOf(text.path)}`,
      subtitle: inTask(text.task),
      body: startOf(plainTextOf(text.body, NOTIFICATION_BODY_LIMIT)),
      target: {
        kind: "thread",
        orgId: text.orgId,
        taskId: text.taskId,
        memberTask: text.memberTask,
        path: text.path,
        threadId: text.threadId,
      },
      sound: text.sound,
    };
  }
}

function crashOf({ code, signal, error }: SessionExit): string {
  if (error !== null) {
    return "The agent's program could not run.";
  }
  return signal === null
    ? `The agent's program ended with exit code ${String(code)}.`
    : `The agent's program was stopped by ${signal}.`;
}

function limitOf({ max, target }: { max: number; target: string }): string {
  return `Went back to ${onOneLine(target)} ${String(max)} ${max === 1 ? "time" : "times"}, the most this flow allows.`;
}

function stepTargetOf({
  taskId,
  runId,
  seq,
}: StepText): Notification["target"] {
  return { kind: "step", taskId, runId, seq };
}

function titleOf({ flow, trail }: StepText): string {
  return trail.length > 0
    ? trail.map((label) => onOneLine(label)).join(" › ")
    : `/${flow}`;
}
