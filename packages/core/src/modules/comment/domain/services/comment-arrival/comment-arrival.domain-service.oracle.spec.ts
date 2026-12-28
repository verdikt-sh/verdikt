import { CommentAnchorVO } from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";
import { CommentThreadAggregate } from "@repo/core/modules/comment/domain/comment-thread/comment-thread.aggregate";
import { CommentEntity } from "@repo/core/modules/comment/domain/comment-thread/comment/comment.entity";
import type { CommentArrival } from "@repo/core/modules/comment/domain/comment-thread/comments-pulled.event";
import {
  CommentArrivalDomainService,
  type ThreadArrivals,
} from "@repo/core/modules/comment/domain/services/comment-arrival/comment-arrival.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Written {
  id: string;
  owner: string;
  minute: number;
  isDeleted: boolean;
}

interface Start {
  threadOwner: string;
  isRemoved: boolean;
  isDocumentMine: boolean;
}

interface Action extends Written {
  place: "stored" | "pulled";
}

interface History extends Start {
  actions: readonly Action[];
}

const ME = "me";
const OWNERS = [ME, "grace"];
const THREAD = "thread";
const TASK = "task";
const PATH = "plan.md";
const ORG = "org";
const MINUTES: Readonly<Record<string, number>> = { c1: 2, c2: 1, c3: 1 };
const PLACES = ["stored", "pulled"] as const;

const EVERY_ACTION: Action[] = PLACES.flatMap((place) =>
  Object.entries(MINUTES).flatMap(([id, minute]) =>
    OWNERS.flatMap((owner) =>
      [false, true].map((isDeleted) => ({
        place,
        id,
        owner,
        minute,
        isDeleted,
      })),
    ),
  ),
);

const EVERY_START: Start[] = OWNERS.flatMap((threadOwner) =>
  [false, true].flatMap((isRemoved) =>
    [false, true].map((isDocumentMine) => ({
      threadOwner,
      isRemoved,
      isDocumentMine,
    })),
  ),
);

function oncePerPlace(actions: readonly Action[]): Action[] {
  return actions.filter(
    ({ place, id }, index) =>
      actions.findIndex((other) => other.place === place && other.id === id) ===
      index,
  );
}

function bodyOf({ id, isDeleted }: Written): string {
  return isDeleted ? "" : `said by ${id}`;
}

function isWrittenBefore(one: Written, other: Written): boolean {
  return one.minute === other.minute
    ? one.id < other.id
    : one.minute < other.minute;
}

function inPlace(
  { actions }: History,
  place: Action["place"],
): readonly Action[] {
  return actions.filter((action) => action.place === place);
}

function arrivalsOf(history: History): CommentArrival[] {
  if (history.isRemoved) return [];
  const stored = inPlace(history, "stored");
  const pulled = inPlace(history, "pulled");
  const isKnown = ({ id }: Written): boolean =>
    stored.some((held) => held.id === id);
  const thread = [...stored, ...pulled.filter((one) => !isKnown(one))];
  const iWroteInThread =
    history.threadOwner === ME || thread.some(({ owner }) => owner === ME);
  return pulled.flatMap((written, index) =>
    isKnown(written) || written.isDeleted || written.owner === ME
      ? []
      : [
          {
            writtenWith: null,
            commentId: written.id,
            threadId: THREAD,
            taskId: TASK,
            path: PATH,
            author: written.owner,
            body: bodyOf(written),
            isReply: thread.some((other) => isWrittenBefore(other, written)),
            iWroteInThread,
            documentMine: history.isDocumentMine,
            memberTask: !history.isDocumentMine,
            seq: index + 1,
          },
        ],
  );
}

function observationsOf(arrivals: readonly CommentArrival[]): Observation[] {
  return [
    {
      checkpoint: "told",
      value: arrivals.map(({ commentId, seq }) => [commentId, seq]),
    },
    {
      checkpoint: "place",
      value: arrivals.map(({ isReply, iWroteInThread }) => [
        isReply,
        iWroteInThread,
      ]),
    },
    { checkpoint: "shown", value: arrivals.map((arrival) => ({ ...arrival })) },
  ];
}

function entityOf(written: Written): CommentEntity {
  const at = new Date(written.minute);
  return new CommentEntity({
    id: written.id,
    props: {
      writtenWith: null,
      orgId: ORG,
      owner: written.owner,
      visibility: "organization",
      body: bodyOf(written),
      editedAt: null,
      deletedAt: written.isDeleted ? at : null,
    },
    createdAt: at,
    updatedAt: at,
  });
}

function threadOf(
  { threadOwner, isRemoved }: Start,
  comments: readonly Written[],
): CommentThreadAggregate {
  const at = new Date(0);
  return new CommentThreadAggregate({
    id: THREAD,
    props: {
      orgId: ORG,
      owner: threadOwner,
      visibility: "organization",
      taskId: TASK,
      path: PATH,
      anchor: new CommentAnchorVO({
        unit: "block",
        exact: "the plan",
        prefix: null,
        suffix: null,
      }),
      resolvedAt: null,
      resolvedBy: null,
      deletedAt: isRemoved ? at : null,
      comments: comments.map(entityOf),
    },
    createdAt: at,
    updatedAt: at,
  });
}

function inputOf(history: History): ThreadArrivals {
  const stored = inPlace(history, "stored");
  return {
    thread: threadOf(history, stored),
    stored: stored.length === 0 ? null : threadOf(history, stored),
    pulled: inPlace(history, "pulled").map((written, index) => ({
      comment: entityOf(written),
      seq: index + 1,
    })),
    me: ME,
    documentMine: history.isDocumentMine,
  };
}

const service = new CommentArrivalDomainService();

function driverWith(
  arrivals: (input: ThreadArrivals) => CommentArrival[],
): Driver<History> {
  return (history, observe) => {
    for (const { checkpoint, value } of observationsOf(
      arrivals(inputOf(history)),
    )) {
      observe(checkpoint, value);
    }
  };
}

const GRACE_OPENS: Action = {
  place: "pulled",
  id: "c2",
  owner: "grace",
  minute: 1,
  isDeleted: false,
};

const OPENED_BY_GRACE: Start = {
  threadOwner: "grace",
  isRemoved: false,
  isDocumentMine: true,
};

const ORACLE: Oracle<History> = {
  name: "comment arrival",
  owns: [
    "packages/core/src/modules/comment/domain/services/comment-arrival/comment-arrival.domain-service.ts",
  ],
  laws: [
    {
      id: "tells-only-the-news",
      statement:
        "a pull tells, in the order the server numbered them, the comments this device did not hold, that another member wrote and that are not deleted, and nothing of a deleted thread",
      authority:
        'comment GLOSSARY "Comment arrival": "A comment a pull brought to this device, seen as news for the user"; ADR-0154: "tells only the comments past the cursor that concern the user, in the order the server numbered them"; comment-arrival.spec "leaves out a comment this device already has, so a replayed page says nothing again", "leaves out my own comments and deleted ones", "gives nothing for a deleted thread"',
    },
    {
      id: "tells-a-reply-from-an-opening",
      statement:
        "an arrival is a reply unless it is the first comment written in its thread, and says whether I opened the thread or wrote in it",
      authority:
        'comment GLOSSARY: "a reply is a comment that is not the first of its thread"; notification GLOSSARY: "of a document of the user or of a thread they wrote in"; comment-arrival.spec "takes the comment written first as the one that opened the thread", "counts a thread I opened as one I wrote in"',
    },
    {
      id: "carries-what-a-notification-shows",
      statement:
        "an arrival carries its thread, task, document, author and text, and whether the task is a member's",
      authority:
        'comment-arrival.spec "gives the first comment of a new thread as an arrival that is no reply, with all it needs to be shown", "gives a reply to a thread I wrote in, on a member\'s task"',
    },
  ],
  limits:
    "A page holds each comment once, so one id pulled twice in a page is left out. Editing dates and the choice of who is told are the notification module's.",
  checkpoints: {
    told: "tells-only-the-news",
    place: "tells-a-reply-from-an-opening",
    shown: "carries-what-a-notification-shows",
  },
  histories: fc
    .record({
      threadOwner: fc.constantFrom(...OWNERS),
      isRemoved: fc.boolean(),
      isDocumentMine: fc.boolean(),
      actions: fc.array(
        fc.record({
          place: fc.constantFrom(...PLACES),
          id: fc.constantFrom("c1", "c2", "c3", "c4", "c5"),
          owner: fc.constantFrom(...OWNERS, "alan"),
          minute: fc.nat(3),
          isDeleted: fc.boolean(),
        }),
        { maxLength: 8 },
      ),
    })
    .map((history) => ({
      ...history,
      actions: oncePerPlace(history.actions),
    })),
  constructed: {
    "a page replayed after its comments were kept": {
      ...OPENED_BY_GRACE,
      actions: [{ ...GRACE_OPENS, place: "stored" }, GRACE_OPENS],
    },
    "a page whose replies come before the opening": {
      ...OPENED_BY_GRACE,
      actions: [
        { ...GRACE_OPENS, id: "c3" },
        { ...GRACE_OPENS, id: "c1", minute: 2 },
        GRACE_OPENS,
      ],
    },
  },
  model: (history) => observationsOf(arrivalsOf(history)),
  driver: driverWith((input) => service.arrivals(input)),
  reach: {
    states: ["silent", "an opening", "a reply", "in a thread of mine"],
    classify: (history) => {
      const arrivals = arrivalsOf(history);
      return [
        ...(arrivals.length === 0 ? ["silent"] : []),
        ...arrivals.map(({ isReply }) => (isReply ? "a reply" : "an opening")),
        ...arrivals
          .filter(({ iWroteInThread }) => iWroteInThread)
          .map(() => "in a thread of mine"),
      ];
    },
  },
  calibrations: [
    {
      name: "a replayed page told again",
      laws: ["tells-only-the-news"],
      driver: driverWith((input) =>
        service.arrivals({ ...input, stored: null }),
      ),
    },
    {
      name: "the first pulled taken as the opening",
      laws: ["tells-a-reply-from-an-opening"],
      driver: driverWith((input) =>
        service
          .arrivals(input)
          .map((arrival, index) => ({ ...arrival, isReply: index > 0 })),
      ),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, Start, Action>(ORACLE, {
  starts: Object.fromEntries(
    EVERY_START.map((start) => [JSON.stringify(start), start]),
  ),
  actions: Object.fromEntries(
    EVERY_ACTION.map((action) => [JSON.stringify(action), action]),
  ),
  history: ({ start, actions }) => ({ ...start, actions }),
  admissible: ({ actions }) => oncePerPlace(actions).length === actions.length,
  state: null,
});
