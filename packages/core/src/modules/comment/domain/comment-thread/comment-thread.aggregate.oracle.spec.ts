import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import {
  CommentThreadAggregate,
  type DeleteCommentInput,
  type ReplyInput,
} from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import { CommentThreadMapper } from "@repo/core/modules/comment/mappers/comment-thread.mapper";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { ranked } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Action =
  | { kind: "reply"; comment: number; by: number; at: number }
  | { kind: "edit"; comment: number; by: number; at: number }
  | { kind: "delete"; comment: number; by: number; at: number }
  | { kind: "resolve"; by: number; at: number }
  | { kind: "reopen"; at: number }
  | { kind: "reload" };

interface History {
  opener: number;
  openedAt: number;
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "opens-with-its-first-comment",
    statement:
      "a thread opens unresolved and not deleted, with one comment of the same author, both written at the opening and both to be saved",
    authority:
      'comment GLOSSARY: "opens a thread on a passage with its first comment"; aggregate.spec "marks a new thread and its first comment as changed"',
  },
  {
    id: "a-reply-joins-the-end-once",
    statement:
      "a reply joins the end of the thread, touches no other row, and a reply already held changes nothing",
    authority:
      'comment GLOSSARY "Comment thread": "in the order they were written"; ADR-0084: "only the rows the change touched"; aggregate.spec "does nothing for a reply it already holds"',
  },
  {
    id: "only-its-author-changes-a-comment",
    statement:
      "an edit replaces the body and dates the edit, only for the author of a live comment; anyone else is refused, and so is a comment deleted or not held, with nothing changed",
    authority:
      'comment GLOSSARY: "Only the author of a comment may change or delete it"; aggregate.spec "refuses to edit or delete a comment it does not hold or that is deleted"',
  },
  {
    id: "the-last-deletion-deletes-the-thread",
    statement:
      "a deletion empties and dates the comment, only for its author, and deletes the thread if and only if no live comment is left",
    authority:
      'comment GLOSSARY: "deleting the last comment left in a thread deletes the thread"; ADR-0084: "A deleted comment keeps its row with deleted_at set"',
  },
  {
    id: "resolves-and-reopens-for-anyone-once",
    statement:
      "resolving names who and when, reopening clears both, whoever asks, and doing either twice changes nothing",
    authority:
      'comment GLOSSARY: "close and open a thread for anyone, and doing either twice changes nothing"',
  },
  {
    id: "shows-a-deleted-comment-only-before-a-live-one",
    statement:
      "a thread shows its live comments and the deleted ones a live comment follows, in order, and nothing once emptied",
    authority:
      'comment GLOSSARY: "A deleted comment still shows, emptied, while a later comment of its thread is there"; ADR-0084',
  },
  {
    id: "a-reload-loses-nothing",
    statement:
      "a thread read back from its rows is the same thread with nothing left to save",
    authority:
      'ADR-0084: "its repository writes both tables in one transaction, only the rows the change touched"',
  },
];

const LIMITS =
  "Nothing but an edit or a deletion is asked of a deleted thread: its repository no longer gives it back. The document and anchor refusals are in the hand-written spec.";

const MEMBERS = ["ada", "grace", "sam"];
const THREAD = "thread";
const ORG = "org";
const MAX_COMMENTS = 5;
const MAPPER = new CommentThreadMapper();

const instant = fc.nat(1_000_000);
const member = fc.nat(MEMBERS.length - 1);
const comment = fc.nat(MAX_COMMENTS - 1);

function asked<Kind extends "reply" | "edit" | "delete">(
  kind: Kind,
): fc.Arbitrary<{ kind: Kind; comment: number; by: number; at: number }> {
  return fc.record({
    kind: fc.constant(kind),
    comment,
    by: member,
    at: instant,
  });
}

const histories: fc.Arbitrary<History> = fc.record({
  opener: member,
  openedAt: instant,
  actions: fc.array(
    fc.oneof(
      { weight: 3, arbitrary: asked("reply") },
      { weight: 2, arbitrary: asked("edit") },
      { weight: 4, arbitrary: asked("delete") },
      fc.record({
        kind: fc.constant("resolve" as const),
        by: member,
        at: instant,
      }),
      fc.record({ kind: fc.constant("reopen" as const), at: instant }),
      fc.record({ kind: fc.constant("reload" as const) }),
    ),
    { maxLength: 14 },
  ),
});

function memberAt(index: number): string {
  return MEMBERS[index] ?? "";
}

function commentAt(index: number): string {
  return `comment-${String(index)}`;
}

function bodyAt(step: number): string {
  return `body-${String(step)}`;
}

interface ModelComment {
  id: string;
  owner: string;
  body: string;
  createdAt: number;
  updatedAt: number;
  editedAt: number | null;
  deletedAt: number | null;
}

interface ModelThread {
  resolved: { by: string; at: number } | null;
  deletedAt: number | null;
  updatedAt: number;
  comments: ModelComment[];
  unsaved: Set<string>;
}

interface Simulation {
  observations: Observation[];
  states: string[];
  thread: ModelThread;
}

function written({
  id,
  owner,
  body,
  at,
}: {
  id: string;
  owner: string;
  body: string;
  at: number;
}): ModelComment {
  return {
    id,
    owner,
    body,
    createdAt: at,
    updatedAt: at,
    editedAt: null,
    deletedAt: null,
  };
}

function admits(thread: ModelThread, action: Action): boolean {
  return (
    thread.deletedAt === null ||
    action.kind === "edit" ||
    action.kind === "delete"
  );
}

interface Asked {
  thread: ModelThread;
  step: number;
  states: string[];
}

function changeOwn(
  { thread, states }: Asked,
  {
    action,
    change,
  }: {
    action: Extract<Action, { kind: "edit" | "delete" }>;
    change: (held: ModelComment) => void;
  },
): string {
  const held = thread.comments.find(
    ({ id }) => id === commentAt(action.comment),
  );
  if (held === undefined || held.deletedAt !== null) {
    states.push(
      held === undefined
        ? `${action.kind} of a comment not held`
        : `${action.kind} of a deleted comment`,
    );
    return EXCEPTION_CODES.COMMENT_NOT_FOUND;
  }
  if (held.owner !== memberAt(action.by)) {
    states.push(`${action.kind} of someone else's comment`);
    return EXCEPTION_CODES.COMMENT_NOT_THE_AUTHOR;
  }
  change(held);
  held.updatedAt = action.at;
  thread.unsaved.add(held.id);
  return "done";
}

const MODEL: Handlers<Action, Asked, string> = {
  reply: ({ thread, step, states }, { comment: index, by, at }) => {
    const id = commentAt(index);
    if (thread.comments.some((held) => held.id === id)) {
      states.push("reply sent again");
      return "done";
    }
    thread.comments.push(
      written({ id, owner: memberAt(by), body: bodyAt(step), at }),
    );
    thread.unsaved.add(id);
    states.push(
      thread.resolved === null ? "replied" : "replied in a resolved thread",
    );
    return "done";
  },
  edit: (asking, action) =>
    changeOwn(asking, {
      action,
      change: (held) => {
        held.body = bodyAt(asking.step);
        held.editedAt = action.at;
        asking.states.push("edited");
      },
    }),
  delete: (asking, action) =>
    changeOwn(asking, {
      action,
      change: (held) => {
        const { thread, states } = asking;
        held.body = "";
        held.deletedAt = action.at;
        const live = thread.comments.filter(
          ({ deletedAt }) => deletedAt === null,
        );
        if (live.length === 0) {
          thread.deletedAt = action.at;
          thread.updatedAt = action.at;
          thread.unsaved.add(THREAD);
          states.push(
            thread.comments.length === 1
              ? "deleted the only comment"
              : "deleted the last comment left",
          );
        } else {
          states.push(
            thread.comments[0] === held
              ? "deleted the first comment, others left"
              : "deleted a reply, others left",
          );
        }
      },
    }),
  resolve: ({ thread, states }, { by, at }) => {
    if (thread.resolved !== null) {
      states.push("resolved twice");
      return "done";
    }
    thread.resolved = { by: memberAt(by), at };
    thread.updatedAt = at;
    thread.unsaved.add(THREAD);
    states.push("resolved");
    return "done";
  },
  reopen: ({ thread, states }, { at }) => {
    if (thread.resolved === null) {
      states.push("reopened while open");
      return "done";
    }
    thread.resolved = null;
    thread.updatedAt = at;
    thread.unsaved.add(THREAD);
    states.push("reopened");
    return "done";
  },
  reload: ({ thread }) => {
    thread.unsaved.clear();
    return "done";
  },
};

function recordOf(thread: ModelThread, openedAt: number): object {
  return {
    createdAt: openedAt,
    updatedAt: thread.updatedAt,
    deletedAt: thread.deletedAt,
    resolvedAt: thread.resolved?.at ?? null,
    resolvedBy: thread.resolved?.by ?? null,
    comments: thread.comments,
    unsaved: [...thread.unsaved].toSorted(),
  };
}

function shownOf({ comments }: ModelThread): object {
  const lastLive = comments.findLastIndex(
    ({ deletedAt }) => deletedAt === null,
  );
  return {
    emptied: lastLive === -1,
    shown: comments.slice(0, lastLive + 1).map(({ id }) => id),
  };
}

function simulate({ opener, openedAt, actions }: History): Simulation {
  const observations: Observation[] = [];
  const states: string[] = ["opened"];
  const observe = (checkpoint: string, value: unknown): void => {
    observations.push({ checkpoint, value: structuredClone(value) });
  };
  const thread: ModelThread = {
    resolved: null,
    deletedAt: null,
    updatedAt: openedAt,
    comments: [
      written({
        id: commentAt(0),
        owner: memberAt(opener),
        body: "first",
        at: openedAt,
      }),
    ],
    unsaved: new Set([THREAD, commentAt(0)]),
  };
  observe("open", recordOf(thread, openedAt));
  observe("shown", shownOf(thread));
  for (const [step, action] of actions.entries()) {
    if (!admits(thread, action)) continue;
    const answer = dispatch(MODEL, {
      subject: { thread, step, states },
      action,
    });
    observe(action.kind, { answer, ...recordOf(thread, openedAt) });
    observe("shown", shownOf(thread));
  }
  return { observations, states, thread };
}

type Loaded = (thread: CommentThreadAggregate) => CommentThreadAggregate;

function reloaded(thread: CommentThreadAggregate): CommentThreadAggregate {
  return MAPPER.toDomain(MAPPER.toPersistence(thread));
}

function recordOfThread(thread: CommentThreadAggregate): object {
  return {
    createdAt: thread.createdAt.getTime(),
    updatedAt: thread.updatedAt.getTime(),
    deletedAt: thread.deletedAt?.getTime() ?? null,
    resolvedAt: thread.resolvedAt?.getTime() ?? null,
    resolvedBy: thread.resolvedBy,
    comments: thread.comments.map((held) => ({
      id: held.id,
      owner: held.owner,
      body: held.body,
      createdAt: held.createdAt.getTime(),
      updatedAt: held.updatedAt.getTime(),
      editedAt: held.editedAt?.getTime() ?? null,
      deletedAt: held.deletedAt?.getTime() ?? null,
    })),
    unsaved: [...thread.changed].toSorted(),
  };
}

const REAL: Handlers<
  Exclude<Action, { kind: "reload" }>,
  { thread: CommentThreadAggregate; step: number },
  void
> = {
  reply: ({ thread, step }, { comment: index, by, at }) => {
    thread.reply({
      writtenWith: null,
      id: commentAt(index),
      body: bodyAt(step),
      author: { orgId: ORG, owner: memberAt(by) },
      at: new Date(at),
    });
  },
  edit: ({ thread, step }, { comment: index, by, at }) => {
    thread.editComment({
      writtenWith: null,
      commentId: commentAt(index),
      body: bodyAt(step),
      by: memberAt(by),
      at: new Date(at),
    });
  },
  delete: ({ thread }, { comment: index, by, at }) => {
    thread.deleteComment({
      commentId: commentAt(index),
      by: memberAt(by),
      at: new Date(at),
    });
  },
  resolve: ({ thread }, { by, at }) => {
    thread.resolve(memberAt(by), new Date(at));
  },
  reopen: ({ thread }, { at }) => {
    thread.reopen(new Date(at));
  },
};

function answerOf(run: () => void): string {
  try {
    run();
    return "done";
  } catch (error) {
    if (error instanceof ExceptionBase) return error.code;
    throw error;
  }
}

function driverWith(load: Loaded): Driver<History> {
  return ({ opener, openedAt, actions }, observe) => {
    let thread = load(
      CommentThreadAggregate.open({
        writtenWith: null,
        id: THREAD,
        taskId: "task",
        path: "plan.md",
        anchor: {
          unit: "block",
          exact: "the plan",
          prefix: null,
          suffix: null,
        },
        comment: { id: commentAt(0), body: "first" },
        author: { orgId: ORG, owner: memberAt(opener) },
        at: new Date(openedAt),
      }),
    );
    const observeShown = (): void => {
      observe("shown", {
        emptied: thread.emptied,
        shown: thread.shownComments.map(({ id }) => id),
      });
    };
    observe("open", recordOfThread(thread));
    observeShown();
    for (const [step, action] of actions.entries()) {
      if (
        thread.removed &&
        action.kind !== "edit" &&
        action.kind !== "delete"
      ) {
        continue;
      }
      let answer = "done";
      if (action.kind === "reload") {
        thread = load(reloaded(thread));
      } else {
        const subject = { thread, step };
        answer = answerOf(() => {
          dispatch(REAL, { subject, action });
        });
      }
      observe(action.kind, { answer, ...recordOfThread(thread) });
      observeShown();
    }
  };
}

class KeepsItsThread extends CommentThreadAggregate {
  public override deleteComment(input: DeleteCommentInput): void {
    super.deleteComment(input);
    this.props.deletedAt = null;
  }
}

class RepliesTwice extends CommentThreadAggregate {
  public override reply(input: ReplyInput): void {
    const known = this.props.comments.findIndex(({ id }) => id === input.id);
    if (known !== -1) this.props.comments.splice(known, 1);
    super.reply(input);
  }
}

class ResolvesAgain extends CommentThreadAggregate {
  public override resolve(by: string, at: Date): void {
    this.props.resolvedAt = null;
    super.resolve(by, at);
  }
}

class LetsAnyoneEdit extends CommentThreadAggregate {
  public override editComment(
    input: Parameters<CommentThreadAggregate["editComment"]>[0],
  ): void {
    const held = this.props.comments.find(({ id }) => id === input.commentId);
    super.editComment({ ...input, by: held?.owner ?? input.by });
  }
}

class ShowsNoDeletedComment extends CommentThreadAggregate {
  public override get shownComments(): CommentThreadAggregate["comments"] {
    return this.props.comments.filter(({ deleted }) => !deleted);
  }
}

function as(Thread: typeof KeepsItsThread): Driver<History> {
  return driverWith((thread) => {
    const { comments } = thread;
    const copy = new Thread({
      id: thread.id,
      props: {
        orgId: thread.orgId,
        owner: thread.owner,
        visibility: thread.storedVisibility,
        taskId: thread.taskId,
        path: thread.path,
        anchor: thread.anchor,
        resolvedAt: thread.resolvedAt,
        resolvedBy: thread.resolvedBy,
        deletedAt: thread.deletedAt,
        comments: [...comments],
      },
      createdAt: thread.createdAt,
      updatedAt: thread.updatedAt,
    });
    for (const id of thread.changed) {
      (copy.changed as Set<string>).add(id);
    }
    return copy;
  });
}

const ORACLE: Oracle<History> = {
  name: "comment thread",
  owns: [
    "packages/core/src/modules/comment/domain/comment-thread/comment-thread.aggregate.ts",
    "packages/core/src/modules/comment/domain/comment-thread/comment/comment.entity.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    open: "opens-with-its-first-comment",
    reply: "a-reply-joins-the-end-once",
    edit: "only-its-author-changes-a-comment",
    delete: "the-last-deletion-deletes-the-thread",
    resolve: "resolves-and-reopens-for-anyone-once",
    reopen: "resolves-and-reopens-for-anyone-once",
    reload: "a-reload-loses-nothing",
    shown: "shows-a-deleted-comment-only-before-a-live-one",
  },
  histories,
  constructed: {
    "the first comment deleted, then the reply left": {
      opener: 0,
      openedAt: 0,
      actions: [
        { kind: "reply", comment: 1, by: 1, at: 10 },
        { kind: "delete", comment: 0, by: 0, at: 20 },
        { kind: "reload" },
        { kind: "delete", comment: 1, by: 1, at: 30 },
        { kind: "edit", comment: 1, by: 1, at: 40 },
      ],
    },
    "resolved from both sides, then reopened twice": {
      opener: 0,
      openedAt: 0,
      actions: [
        { kind: "resolve", by: 1, at: 10 },
        { kind: "reload" },
        { kind: "resolve", by: 0, at: 20 },
        { kind: "reply", comment: 1, by: 0, at: 30 },
        { kind: "reopen", at: 40 },
        { kind: "reopen", at: 50 },
      ],
    },
    "a reply sent again after its author deleted it": {
      opener: 0,
      openedAt: 0,
      actions: [
        { kind: "reply", comment: 1, by: 1, at: 10 },
        { kind: "delete", comment: 1, by: 1, at: 20 },
        { kind: "reply", comment: 1, by: 1, at: 30 },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((thread) => thread),
  reach: {
    states: [
      "opened",
      "replied",
      "replied in a resolved thread",
      "reply sent again",
      "edited",
      "edit of a comment not held",
      "edit of a deleted comment",
      "edit of someone else's comment",
      "delete of a comment not held",
      "delete of a deleted comment",
      "delete of someone else's comment",
      "deleted the only comment",
      "deleted the last comment left",
      "deleted the first comment, others left",
      "deleted a reply, others left",
      "resolved",
      "resolved twice",
      "reopened",
      "reopened while open",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a thread that outlives its last comment",
      laws: ["the-last-deletion-deletes-the-thread"],
      driver: as(KeepsItsThread),
    },
    {
      name: "a reply sent again that moves to the end",
      laws: ["a-reply-joins-the-end-once"],
      driver: as(RepliesTwice),
    },
    {
      name: "a second resolve that takes the thread over",
      laws: ["resolves-and-reopens-for-anyone-once"],
      driver: as(ResolvesAgain),
    },
    {
      name: "a comment anyone edits",
      laws: ["only-its-author-changes-a-comment"],
      driver: as(LetsAnyoneEdit),
    },
    {
      name: "a deleted comment that never shows",
      laws: ["shows-a-deleted-comment-only-before-a-live-one"],
      driver: as(ShowsNoDeletedComment),
    },
  ],
};

oracleSuite(ORACLE);

type Untimed<A> = A extends { at: number } ? Omit<A, "at"> : A;

const FIRST_INSTANT = 1_000_000;

function timed(actions: readonly Untimed<Action>[]): History {
  return {
    opener: 0,
    openedAt: FIRST_INSTANT,
    actions: actions.map((untimed, index) => ({
      ...untimed,
      at: FIRST_INSTANT + index + 1,
    })),
  };
}

function withoutStep(value: unknown): unknown {
  return typeof value === "string"
    ? value.replace(/^body-\d+$/u, "body")
    : value;
}

function canonical(value: unknown): unknown {
  const plain: unknown = JSON.parse(
    JSON.stringify(value, (_key, part: unknown) => withoutStep(part)),
  );
  return ranked(plain, (instantOf) => instantOf >= FIRST_INSTANT);
}

exhaustiveSuite<History, null, Untimed<Action>>(ORACLE, {
  starts: { "opened by ada": null },
  actions: {
    "grace replies": { kind: "reply", comment: 1, by: 1 },
    "ada replies": { kind: "reply", comment: 2, by: 0 },
    "ada edits the first comment": { kind: "edit", comment: 0, by: 0 },
    "grace edits the first comment": { kind: "edit", comment: 0, by: 1 },
    "grace edits her reply": { kind: "edit", comment: 1, by: 1 },
    "ada edits the reply of grace": { kind: "edit", comment: 1, by: 0 },
    "ada deletes the first comment": { kind: "delete", comment: 0, by: 0 },
    "grace deletes the first comment": { kind: "delete", comment: 0, by: 1 },
    "grace deletes her reply": { kind: "delete", comment: 1, by: 1 },
    "ada deletes the reply of grace": { kind: "delete", comment: 1, by: 0 },
    "ada deletes her reply": { kind: "delete", comment: 2, by: 0 },
    "ada resolves": { kind: "resolve", by: 0 },
    "grace resolves": { kind: "resolve", by: 1 },
    reopen: { kind: "reopen" },
    reload: { kind: "reload" },
  },
  history: ({ actions }) => timed(actions),
  admissible: ({ actions }) => {
    const last = timed(actions).actions.at(-1);
    return (
      last === undefined ||
      admits(simulate(timed(actions.slice(0, -1))).thread, last)
    );
  },
  state: {
    model: (history) =>
      canonical(recordOf(simulate(history).thread, history.openedAt)),
    observed: (trace) => canonical(trace.slice(-2).map(({ value }) => value)),
  },
});
