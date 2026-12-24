import { Injectable } from "@nestjs/common";
import type { Notification } from "@repo/core/modules/notification/domain/notification/notification.types";

export const NOTIFICATION_BODY_LIMIT = 180;

export const REPLY_WITHOUT_MESSAGE =
  "The agent finished its reply without a message.";

const ELLIPSIS = "…";
const CODE_BLOCK = "[code]";
const BULLET = "•";
const WORD_CUT_SPAN = 40;

const FENCE = /^\s*(?:`{3,}|~{3,})/u;
const QUOTE_MARKS = /^\s{0,3}(?:>\s?)+/u;
const HEADING_MARKS = /^\s{0,3}#{1,6}(?:\s+|$)/u;
const LIST_MARKER = /^\s*(?:[-*+]|\d{1,9}[.)])\s+/u;
const CODE_SPAN = /(`+[^`]*?`+)/u;
const INLINE_RULES: readonly (readonly [RegExp, string])[] = [
  [/!\[([^\]]*)\]\([^)]*\)/gu, "$1"],
  [/\[([^\]]+)\]\([^)]*\)/gu, "$1"],
  [/<((?:https?|mailto):[^>\s]+)>/gu, "$1"],
  [/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/gu, "$2"],
  [/(?<![\w*])\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*(?![\w*])/gu, "$1"],
  [/(?<![\w_])_(?=[^\s_])([^_]+?)(?<=[^\s_])_(?![\w_])/gu, "$1"],
  [/~~(?=\S)(.+?)(?<=\S)~~/gu, "$1"],
];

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
  waitsFor: "answer" | "approval";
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

export interface RunEndedText extends StepText {
  status: "success" | "failed";
  at: Date;
}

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

function inlinePlain(text: string): string {
  return text
    .split(CODE_SPAN)
    .map((part, index) =>
      index % 2 === 1
        ? part.replaceAll(/^`+|`+$/gu, "")
        : INLINE_RULES.reduce(
            (plain, [rule, kept]) => plain.replaceAll(rule, kept),
            part,
          ),
    )
    .join("");
}

function linePlain(line: string): string {
  const unquoted = line.replace(QUOTE_MARKS, "").replace(HEADING_MARKS, "");
  const item = LIST_MARKER.exec(unquoted);
  return item === null
    ? inlinePlain(unquoted)
    : `${BULLET} ${inlinePlain(unquoted.slice(item[0].length))}`;
}

function plainTextOf(markdown: string): string {
  const lines: string[] = [];
  let inCode = false;
  for (const line of markdown.split(/\r?\n/u)) {
    if (FENCE.test(line)) {
      if (!inCode) {
        lines.push(CODE_BLOCK);
      }
      inCode = !inCode;
    } else if (!inCode) {
      lines.push(linePlain(line));
    }
  }
  return flatten(lines.join(" "));
}

function startOf(flat: string): string {
  if (flat.length <= NOTIFICATION_BODY_LIMIT) {
    return flat;
  }
  const room = NOTIFICATION_BODY_LIMIT - ELLIPSIS.length;
  const space = flat.lastIndexOf(" ", room);
  const cut = space > room - WORD_CUT_SPAN ? space : room;
  return `${flat.slice(0, cut).trimEnd()}${ELLIPSIS}`;
}

function flatten(text: string): string {
  return text.replaceAll(/\s+/gu, " ").trim();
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
  return played === null ? happens : `${happens} · ${flatten(played)}`;
}

function documentOf(path: string): string {
  return path.split("/").findLast((part) => part !== "") ?? path;
}

@Injectable()
export class NotificationTextDomainService {
  public replyFinished(text: ReplyFinishedText): Notification {
    const body = startOf(plainTextOf(text.lastMessage ?? ""));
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
      body: startOf(
        text.ask === "permission"
          ? flatten(text.request)
          : plainTextOf(text.request),
      ),
      target: {
        kind: "session",
        taskId: text.taskId,
        sessionId: text.sessionId,
      },
      sound: text.sound,
    };
  }

  public suspendedId({ runId, seq }: Pick<StepText, "runId" | "seq">): string {
    return `needs-you:${runId}:${seq}`;
  }

  public stepSuspended(text: StepSuspendedText): Notification {
    const flow = titleOf(text);
    return {
      id: this.suspendedId(text),
      kind: "needs-you",
      title: flow,
      subtitle: whatHappens({
        happens:
          text.waitsFor === "answer" ? "Has a question" : "Needs your approval",
        task: text.task,
        session: flow,
      }),
      body: startOf(
        text.waitsFor === "answer"
          ? plainTextOf(text.text)
          : flatten(text.text),
      ),
      target: {
        kind: "step",
        taskId: text.taskId,
        runId: text.runId,
        seq: text.seq,
      },
      sound: text.sound,
    };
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
      target: {
        kind: "step",
        taskId: text.taskId,
        runId: text.runId,
        seq: text.seq,
      },
      sound: text.sound,
    };
  }

  public stepFailed(text: StepFailedText): Notification {
    const flow = titleOf(text);
    const { limit } = text;
    const failure =
      limit === null ? flatten(text.failure ?? "") : limitOf(limit);
    return {
      id: `step-failed:${text.runId}:${text.seq}`,
      kind: limit === null ? "step-failed" : "needs-you",
      title: flow,
      subtitle: whatHappens({
        happens: naming(
          `${limit === null ? "Failed" : "Needs you"} · ${flatten(text.step)}`,
          text.trail.length > 0 ? null : text.item,
        ),
        task: text.task,
        session: flow,
      }),
      body: failure === "" ? STEP_FAILED_WITHOUT_REASON : startOf(failure),
      target: {
        kind: "step",
        taskId: text.taskId,
        runId: text.runId,
        seq: text.seq,
      },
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
      target: {
        kind: "step",
        taskId: text.taskId,
        runId: text.runId,
        seq: text.seq,
      },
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
      body: startOf(plainTextOf(text.body)),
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

function limitOf({ max, target }: { max: number; target: string }): string {
  return `Went back to ${flatten(target)} ${String(max)} ${max === 1 ? "time" : "times"}, the most this flow allows.`;
}

function titleOf({ flow, trail }: StepText): string {
  return trail.length > 0
    ? trail.map((label) => flatten(label)).join(" › ")
    : `/${flow}`;
}
