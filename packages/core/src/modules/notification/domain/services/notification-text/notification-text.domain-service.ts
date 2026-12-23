import { Injectable } from "@nestjs/common";
import type { Notification } from "@repo/core/modules/notification/domain/notification/notification.types";

export const NOTIFICATION_BODY_LIMIT = 180;

export const REPLY_WITHOUT_MESSAGE =
  "The agent finished its reply without a message.";

export const REQUEST_WITHOUT_DETAIL = "Open the session to answer it.";

export const STEP_WITHOUT_DETAIL = "Open the step to answer it.";

const ELLIPSIS = "…";
const CODE_BLOCK = "[code]";
const BULLET = "•";
const WORD_CUT_SPAN = 40;
const HALF_CHARACTER = /[\uD800-\uDBFF]$/u;

const FENCE = /^(?<indent>\s*)(?<marks>`{3,}|~{3,})(?<rest>[\s\S]*)$/u;
const DEEPEST_CLOSING_INDENT = 3;
const TAB_WIDTH = 4;
const QUOTE_MARKS = /^\s{0,3}(?:>\s?)+/u;
const HEADING_MARKS = /^\s{0,3}#{1,6}(?:\s+|$)/u;
const LIST_MARKER = /^\s*(?:[-*+]|\d{1,9}[.)])\s+/u;
const LIST_MARKERS = /^(?:\s*(?:[-*+]|\d{1,9}[.)])\s+)+/u;
const BACKTICKS = /`+/gu;
const CODE_EDGE = "\uFFFF";
const KEPT_CODE = /\uFFFF(\d+)\uFFFF/gu;
const INLINE_RULES: readonly (readonly [RegExp, string])[] = [
  [/!\[([^[\]]*)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/gu, "$1"],
  [/\[([^[\]]+)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/gu, "$1"],
  [/<((?:https?|mailto):[^<>\s]+)>/gu, "$1"],
  [/\*\*(?=[^\s*]|\*(?!\*))([^*]*(?:\*(?!\*)[^*]*)*)(?<=\S)\*\*/gu, "$1"],
  [
    /(?<![\p{L}\p{N}])__(?=[^\s_]|_(?!_))([^_]*(?:_(?!_)[^_]*)*)(?<=\S)__(?![\p{L}\p{N}])/gu,
    "$1",
  ],
  [/(?<![\w*])\*(?=[^\s*])([^*]+)(?<=[^\s*])\*(?![\w*])/gu, "$1"],
  [/(?<![\w_])_(?=[^\s_])([^_]+)(?<=[^\s_])_(?![\w_])/gu, "$1"],
  [/~~(?=[^\s~]|~(?!~))([^~]*(?:~(?!~)[^~]*)*)(?<=\S)~~/gu, "$1"],
];

interface OpenFence {
  marks: string;
  indent: number;
  itemWidth: number;
  isQuoted: boolean;
}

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

function closingRuns(runs: readonly RegExpExecArray[]): (number | null)[] {
  const nextOfLength = new Map<number, number>();
  return runs
    .map((_run, index) => runs.length - 1 - index)
    .map((index) => {
      const length = runs[index]?.[0].length ?? 0;
      const closing = nextOfLength.get(length) ?? null;
      nextOfLength.set(length, index);
      return closing;
    })
    .toReversed();
}

function withCodeApart(text: string): { text: string; codes: string[] } {
  const runs = [...text.matchAll(BACKTICKS)];
  const closings = closingRuns(runs);
  const codes: string[] = [];
  let kept = "";
  let end = 0;
  for (const [index, run] of runs.entries()) {
    const closing = runs[closings[index] ?? -1];
    if (run.index < end || closing === undefined) {
      continue;
    }
    kept += `${text.slice(end, run.index)}${CODE_EDGE}${String(codes.length)}${CODE_EDGE}`;
    codes.push(text.slice(run.index + run[0].length, closing.index));
    end = closing.index + closing[0].length;
  }
  return { text: `${kept}${text.slice(end)}`, codes };
}

function inlinePlain(markdown: string): string {
  const { text, codes } = withCodeApart(markdown.replaceAll(CODE_EDGE, ""));
  return INLINE_RULES.reduce(
    (plain, [rule, kept]) => plain.replaceAll(rule, kept),
    text,
  ).replaceAll(KEPT_CODE, (_all, code: string) => codes[Number(code)] ?? "");
}

function linePlain(line: string): string {
  const unquoted = line.replace(QUOTE_MARKS, "").replace(HEADING_MARKS, "");
  const item = LIST_MARKER.exec(unquoted);
  return item === null
    ? inlinePlain(unquoted)
    : `${BULLET} ${inlinePlain(unquoted.slice(item[0].length))}`;
}

function widthOf(text: string): number {
  let width = 0;
  for (const character of text) {
    width += character === "\t" ? TAB_WIDTH - (width % TAB_WIDTH) : 1;
  }
  return width;
}

function fenceOpenedBy(line: string): OpenFence | null {
  const content = line.replace(QUOTE_MARKS, "");
  const markers = LIST_MARKERS.exec(content)?.[0] ?? "";
  const {
    indent = "",
    marks = "",
    rest = "",
  } = FENCE.exec(content.slice(markers.length))?.groups ?? {};
  return marks === "" || (marks.startsWith("`") && rest.includes("`"))
    ? null
    : {
        marks,
        indent: widthOf(markers + indent),
        itemWidth: widthOf(markers),
        isQuoted: content.length < line.length,
      };
}

function isLeft(fence: OpenFence, line: string): boolean {
  const start = line.search(/\S/u);
  if (fence.isQuoted) {
    return !QUOTE_MARKS.test(line);
  }
  return start !== -1 && widthOf(line.slice(0, start)) < fence.itemWidth;
}

function isClosed(fence: OpenFence, line: string): boolean {
  const content = fence.isQuoted ? line.replace(QUOTE_MARKS, "") : line;
  const {
    indent = "",
    marks = "",
    rest = "",
  } = FENCE.exec(content)?.groups ?? {};
  return (
    marks.startsWith(fence.marks) &&
    rest.trim() === "" &&
    widthOf(indent) <= fence.indent + DEEPEST_CLOSING_INDENT
  );
}

function shownBy(line: string, fence: OpenFence | null): string {
  if (fence === null) {
    return flatten(linePlain(line));
  }
  return fence.itemWidth === 0 ? CODE_BLOCK : `${BULLET} ${CODE_BLOCK}`;
}

function plainTextOf(markdown: string): string {
  let plain = "";
  let fence: OpenFence | null = null;
  for (const line of markdown.split(/\r?\n/u)) {
    if (plain.length > NOTIFICATION_BODY_LIMIT) {
      break;
    }
    if (fence !== null && !isLeft(fence, line)) {
      fence = isClosed(fence, line) ? null : fence;
      continue;
    }
    fence = fenceOpenedBy(line);
    const shown = line.trim() === "" ? "" : shownBy(line, fence);
    plain += plain === "" || shown === "" ? shown : ` ${shown}`;
  }
  return plain;
}

function startOf(flat: string): string {
  if (flat.length <= NOTIFICATION_BODY_LIMIT) {
    return flat;
  }
  const room = NOTIFICATION_BODY_LIMIT - ELLIPSIS.length;
  const space = flat.lastIndexOf(" ", room);
  const cut = space > room - WORD_CUT_SPAN ? space : room;
  return `${flat.slice(0, cut).replace(HALF_CHARACTER, "").trimEnd()}${ELLIPSIS}`;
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
    const body = startOf(
      text.ask === "permission"
        ? flatten(text.request)
        : plainTextOf(text.request),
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

  public suspendedId({ runId, seq }: Pick<StepText, "runId" | "seq">): string {
    return `needs-you:${runId}:${seq}`;
  }

  public stepSuspended(text: StepSuspendedText): Notification {
    const flow = titleOf(text);
    const body = startOf(
      text.waitsFor === "answer" ? plainTextOf(text.text) : flatten(text.text),
    );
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
      body: body === "" ? STEP_WITHOUT_DETAIL : body,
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
