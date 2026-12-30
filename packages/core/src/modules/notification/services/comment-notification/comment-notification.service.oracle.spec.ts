import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CommentArrival } from "@repo/core/modules/comment/comment.service";
import { CommentsPulledEvent } from "@repo/core/modules/comment/domain/comment-thread/comments-pulled.event";
import {
  NOTIFICATION_DB,
  type NotificationDb,
} from "@repo/core/modules/notification/database/notification.tables";
import {
  NOTIFIED_COMMENT_CURSOR_REPOSITORY,
  type NotifiedCommentCursorRepositoryPort,
} from "@repo/core/modules/notification/database/notified-comment-cursor/notified-comment-cursor.repository.port";
import { NotifiedCommentCursorAggregate } from "@repo/core/modules/notification/domain/notified-comment-cursor/notified-comment-cursor.aggregate";
import { CommentNotificationService } from "@repo/core/modules/notification/services/comment-notification/comment-notification.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  bootNotifications,
  type NotificationBed,
} from "@repo/core/test-utils/notification-testing";
import {
  type ActionOf,
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";
import { afterAll, beforeAll } from "vitest";

type Action =
  | { kind: "write"; concerns: boolean[]; memberTask: boolean }
  | { kind: "edit"; which: number }
  | { kind: "leave" }
  | { kind: "come-back" }
  | { kind: "pull"; size: number; again: boolean; pages: number }
  | { kind: "miss"; size: number }
  | { kind: "replay" }
  | { kind: "toggle" };

interface History {
  before: number;
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "the-first-pull-tells-nothing",
    statement:
      "the first page an organisation sends tells nothing, and neither does any comment the server had already numbered by then",
    authority:
      'ADR-0154: "The first pull of an organisation only sets the cursor to the highest number it reached, and tells nothing"',
  },
  {
    id: "tells-each-comment-that-concerns-me-once",
    statement:
      "every later comment that concerns the user is told exactly once, in the order the server numbered them, whatever the pages, their replays, a pull cut short, a page the notifications missed, and a later edit, even one that comes in the pull that brings its task back into the sync window; one pulled while the preference is off is never told",
    authority:
      'ADR-0154: "Every later pull tells only the comments past the cursor that concern the user, in the order the server numbered them", "turning them back on brings no flood"; ADR-0248: "A comment already announced on this device is never announced again"; notification GLOSSARY: "A comment is told once"',
  },
];

const LIMITS =
  "The pages come from a small model of the server and of the comments this device keeps, not from the sync module. A comment pulled while its task is out of the sync window counts as taken into account, so it is not told when the task comes back, unless an edit gave it a new number since: it was never told. Leaving an organisation is not played. The upgrade of an existing install and a stop between keeping a comment and showing it are in the hand-written specs. One module serves every history, each under its own organisation: the restart is in the hand-written spec.";

const RUNS = 60;

const histories: fc.Arbitrary<History> = fc.record({
  before: fc.nat(4),
  actions: fc.array(
    fc.oneof(
      {
        weight: 3,
        arbitrary: fc.record({
          kind: fc.constant("write" as const),
          concerns: fc.array(fc.boolean(), { minLength: 1, maxLength: 5 }),
          memberTask: fc.boolean(),
        }),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          kind: fc.constant("edit" as const),
          which: fc.nat(9),
        }),
      },
      fc.record({ kind: fc.constant("leave" as const) }),
      fc.record({ kind: fc.constant("come-back" as const) }),
      {
        weight: 4,
        arbitrary: fc.record({
          kind: fc.constant("pull" as const),
          size: fc.integer({ min: 1, max: 4 }),
          again: fc.boolean(),
          pages: fc.integer({ min: 1, max: 4 }),
        }),
      },
      fc.record({
        kind: fc.constant("miss" as const),
        size: fc.integer({ min: 1, max: 4 }),
      }),
      fc.record({ kind: fc.constant("replay" as const) }),
      fc.record({ kind: fc.constant("toggle" as const) }),
    ),
    { maxLength: 14 },
  ),
});

interface Written {
  id: number;
  seq: number;
  concerns: boolean;
  memberTask: boolean;
  edited: boolean;
}

interface Page {
  reached: number;
  cursor: number;
  brought: Written[];
  arrivals: Written[];
  wanted: boolean;
  missed: boolean;
}

class World {
  public readonly pages: Page[] = [];
  private comments: Written[] = [];
  private readonly kept = new Set<number>();
  private head = 0;
  private after = 0;
  private away = false;
  private wanted = true;

  public write(concerns: readonly boolean[], memberTask: boolean): void {
    for (const concerned of concerns) {
      this.head += 1;
      this.comments.push({
        id: this.comments.length + 1,
        seq: this.head,
        concerns: concerned,
        memberTask,
        edited: false,
      });
    }
  }

  public edit(which: number): void {
    const edited = this.comments[which % Math.max(1, this.comments.length)];
    if (edited === undefined) return;
    this.head += 1;
    const seq = this.head;
    this.comments = this.comments.map((comment) =>
      comment.id === edited.id ? { ...comment, seq, edited: true } : comment,
    );
  }

  public leave(): void {
    this.away = true;
    for (const { id, memberTask } of this.comments) {
      if (memberTask) this.kept.delete(id);
    }
  }

  public comeBack(): void {
    if (!this.away) return;
    this.away = false;
    this.replay();
  }

  public replay(): void {
    this.after = 0;
  }

  public toggle(): void {
    this.wanted = !this.wanted;
  }

  public miss({ size }: ActionOf<Action, "miss">): void {
    const from = this.pages.length;
    this.pull({ kind: "pull", size, again: false, pages: 1 });
    for (const page of this.pages.slice(from)) page.missed = true;
  }

  public pull({ size, again, pages }: ActionOf<Action, "pull">): void {
    for (let count = 0; count < pages; count += 1) {
      const waiting = this.comments
        .filter(({ seq }) => seq > this.after)
        .toSorted((one, other) => one.seq - other.seq);
      const brought = waiting.slice(0, size);
      const more = waiting.length > size;
      const arrivals = brought.filter(
        ({ id, memberTask }) =>
          !this.kept.has(id) && !(memberTask && this.away),
      );
      for (const { id } of arrivals) this.kept.add(id);
      this.after = more ? (brought.at(-1)?.seq ?? this.head) : this.head;
      const page = {
        reached: this.head,
        cursor: this.after,
        brought,
        arrivals,
        wanted: this.wanted,
        missed: false,
      };
      this.pages.push(page, ...(again ? [page] : []));
      if (!more) return;
    }
  }
}

const PLAYED: Handlers<Action, World, void> = {
  write: (world, { concerns, memberTask }) => {
    world.write(concerns, memberTask);
  },
  edit: (world, { which }) => {
    world.edit(which);
  },
  leave: (world) => {
    world.leave();
  },
  "come-back": (world) => {
    world.comeBack();
  },
  pull: (world, action) => {
    world.pull(action);
  },
  miss: (world, action) => {
    world.miss(action);
  },
  replay: (world) => {
    world.replay();
  },
  toggle: (world) => {
    world.toggle();
  },
};

function pagesOf({ before, actions }: History): Page[] {
  const world = new World();
  world.write(
    Array.from({ length: before }, () => true),
    false,
  );
  for (const action of actions) dispatch(PLAYED, { subject: world, action });
  return world.pages;
}

function simulate(history: History): {
  observations: Observation[];
  states: string[];
} {
  const all = pagesOf(history);
  const [first, ...later] = all.filter(({ missed }) => !missed);
  if (first === undefined) {
    return { observations: [], states: ["never pulled"] };
  }
  const states: string[] = [
    first.cursor < first.reached ? "a first pull cut in pages" : "a first pull",
  ];
  if (all.some(({ missed }) => missed)) states.push("a missed page");
  const observations: Observation[] = [{ checkpoint: "first-page", value: [] }];
  const seen = new Map(first.brought.map(({ id, seq }) => [id, seq]));
  const notified = new Set(
    first.arrivals.filter(({ concerns }) => concerns).map(({ id }) => id),
  );
  let accounted = first.reached;
  for (const page of later) {
    const past = page.arrivals.filter(
      ({ seq, concerns }) => concerns && seq > accounted,
    );
    const mine = past.filter(({ id }) => !notified.has(id));
    if (past.length > mine.length) {
      states.push("a notified comment back under a new number");
    }
    if (mine.length > 0) {
      states.push(page.wanted ? "told" : "silenced by the preference");
      if (page.cursor < page.reached) {
        states.push("news in a page before the last");
      }
    }
    for (const { id, seq } of page.brought) {
      const known = seen.get(id);
      if (known === seq) states.push("a comment again");
      if (known !== undefined && known < seq) states.push("an edited comment");
    }
    if (
      page.arrivals.some(
        ({ id, seq, edited }) => edited && seen.has(id) && seq > first.reached,
      )
    ) {
      states.push("an edited comment kept anew");
    }
    for (const { id, seq } of page.brought) seen.set(id, seq);
    for (const { id, concerns } of page.arrivals) {
      if (concerns) notified.add(id);
    }
    accounted = Math.max(accounted, page.cursor);
    observations.push({
      checkpoint: "later-page",
      value: page.wanted ? mine.map(({ id }) => `comment ${String(id)}`) : [],
    });
  }
  return { observations, states };
}

let bed: NotificationBed;
let directory: string;
let organisations = 0;
const arrivalsOnly = new Map<string, number>();

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "verdikt-comment-oracle-"));
  bed = await bootNotifications(directory);
});

afterAll(async () => {
  await bed.module.close();
  await rm(directory, { recursive: true, force: true });
});

function arrivalOf({ id, seq, concerns }: Written): CommentArrival {
  return {
    writtenWith: null,
    commentId: `comment-${String(id)}`,
    threadId: "thread",
    taskId: "task",
    path: "plan.md",
    author: "grace",
    body: `comment ${String(id)}`,
    isReply: true,
    iWroteInThread: concerns,
    documentMine: false,
    memberTask: false,
    seq,
  };
}

function driverWith(
  after: (orgId: string, page: Page) => Promise<void>,
): Driver<History> {
  return async (history, observe) => {
    organisations += 1;
    const orgId = `org-${String(organisations)}`;
    const service = bed.module.get(CommentNotificationService);
    for (const [index, page] of pagesOf(history)
      .filter(({ missed }) => !missed)
      .entries()) {
      await bed.module
        .get(PreferenceService)
        .set("deviceNotifications", { comment: page.wanted });
      const told = bed.notifier.notified.length;
      await service.handle(
        new CommentsPulledEvent(orgId, {
          reached: page.reached,
          cursor: page.cursor,
          arrivals: page.arrivals.map(arrivalOf),
        }),
      );
      await after(orgId, page);
      observe(
        index === 0 ? "first-page" : "later-page",
        bed.notifier.notified.slice(told).map(({ body }) => body),
      );
    }
  };
}

function cursors(): NotifiedCommentCursorRepositoryPort {
  return bed.module.get<symbol, NotifiedCommentCursorRepositoryPort>(
    NOTIFIED_COMMENT_CURSOR_REPOSITORY,
  );
}

const ORACLE: Oracle<History> = {
  name: "comment notification",
  owns: [
    "packages/core/src/modules/notification/services/comment-notification/comment-notification.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    "first-page": "the-first-pull-tells-nothing",
    "later-page": "tells-each-comment-that-concerns-me-once",
  },
  histories,
  constructed: {
    "a long pull whose first page says how far the server reached": {
      before: 2,
      actions: [
        { kind: "pull", size: 4, again: false, pages: 1 },
        {
          kind: "write",
          concerns: [true, true, false, true],
          memberTask: false,
        },
        { kind: "pull", size: 1, again: false, pages: 4 },
      ],
    },
    "a first pull cut short, then replayed from the start": {
      before: 4,
      actions: [
        { kind: "pull", size: 2, again: false, pages: 1 },
        { kind: "write", concerns: [true], memberTask: false },
        { kind: "replay" },
        { kind: "pull", size: 2, again: true, pages: 4 },
      ],
    },
    "comments pulled while the preference is off": {
      before: 0,
      actions: [
        { kind: "pull", size: 1, again: false, pages: 1 },
        { kind: "write", concerns: [true, true], memberTask: false },
        { kind: "toggle" },
        { kind: "pull", size: 1, again: false, pages: 1 },
        { kind: "toggle" },
        { kind: "replay" },
        { kind: "pull", size: 1, again: false, pages: 2 },
      ],
    },
    "a told comment edited, whose task leaves the sync window and comes back": {
      before: 1,
      actions: [
        { kind: "pull", size: 4, again: false, pages: 1 },
        { kind: "write", concerns: [true, true], memberTask: true },
        { kind: "pull", size: 1, again: false, pages: 4 },
        { kind: "edit", which: 1 },
        { kind: "pull", size: 4, again: false, pages: 1 },
        { kind: "leave" },
        { kind: "come-back" },
        { kind: "pull", size: 1, again: false, pages: 4 },
      ],
    },
    "a told comment edited while its task is out, both back in one pull": {
      before: 1,
      actions: [
        { kind: "pull", size: 4, again: false, pages: 1 },
        { kind: "write", concerns: [true, true], memberTask: true },
        { kind: "pull", size: 4, again: false, pages: 1 },
        { kind: "leave" },
        { kind: "edit", which: 1 },
        { kind: "come-back" },
        { kind: "pull", size: 1, again: false, pages: 4 },
      ],
    },
    "a told comment whose edit came in a missed page": {
      before: 1,
      actions: [
        { kind: "pull", size: 4, again: false, pages: 1 },
        { kind: "write", concerns: [true], memberTask: true },
        { kind: "pull", size: 4, again: false, pages: 1 },
        { kind: "edit", which: 1 },
        { kind: "miss", size: 4 },
        { kind: "leave" },
        { kind: "come-back" },
        { kind: "pull", size: 4, again: false, pages: 1 },
      ],
    },
    "a comment pulled while its task is out, back unedited": {
      before: 1,
      actions: [
        { kind: "pull", size: 4, again: false, pages: 1 },
        { kind: "leave" },
        { kind: "write", concerns: [true], memberTask: true },
        { kind: "pull", size: 4, again: false, pages: 1 },
        { kind: "come-back" },
        { kind: "pull", size: 4, again: false, pages: 1 },
      ],
    },
    "nothing pulled": { before: 0, actions: [] },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(() => Promise.resolve()),
  reach: {
    states: [
      "never pulled",
      "a first pull",
      "a first pull cut in pages",
      "told",
      "silenced by the preference",
      "news in a page before the last",
      "a comment again",
      "an edited comment",
      "an edited comment kept anew",
      "a missed page",
      "a notified comment back under a new number",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a device that forgets the comments it told",
      laws: ["tells-each-comment-that-concerns-me-once"],
      driver: driverWith(async (orgId) => {
        await bed.module
          .get<symbol, NotificationDb>(NOTIFICATION_DB)
          .deleteFrom("notified_comment")
          .where("org_id", "=", orgId)
          .execute();
      }),
    },
    {
      name: "a cursor that jumps to how far the server reached",
      laws: ["tells-each-comment-that-concerns-me-once"],
      driver: driverWith(async (orgId, page) => {
        const cursor = await cursors().getById(orgId);
        if (cursor === null) return;
        cursor.advance(page.reached, new Date());
        await cursors().save(cursor);
      }),
    },
    {
      name: "a cursor that moves only with the comments it is handed",
      laws: ["tells-each-comment-that-concerns-me-once"],
      driver: driverWith(async (orgId, page) => {
        const cursor = await cursors().getById(orgId);
        if (cursor === null) return;
        const known = arrivalsOnly.get(orgId) ?? cursor.seq;
        const seq = Math.max(known, ...page.arrivals.map((one) => one.seq));
        arrivalsOnly.set(orgId, seq);
        await cursors().delete(cursor);
        await cursors().save(
          NotifiedCommentCursorAggregate.start({
            orgId,
            seq,
            at: new Date(),
          }),
        );
      }),
    },
    {
      name: "a cursor lost after each page",
      laws: ["tells-each-comment-that-concerns-me-once"],
      driver: driverWith(async (orgId) => {
        const cursor = await cursors().getById(orgId);
        if (cursor !== null) await cursors().delete(cursor);
      }),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

const PULL_ALL: Action = { kind: "pull", size: 1, again: false, pages: 4 };

exhaustiveSuite<History, History, Action[]>(ORACLE, {
  starts: {
    "a comment told on a member task": {
      before: 0,
      actions: [
        PULL_ALL,
        { kind: "write", concerns: [true], memberTask: true },
        PULL_ALL,
      ],
    },
    "no comment before": { before: 0, actions: [] },
    "two comments before": { before: 2, actions: [] },
  },
  actions: {
    "write one": [{ kind: "write", concerns: [true], memberTask: false }],
    "write three, two of them for me": [
      {
        kind: "write",
        concerns: [true, false, true],
        memberTask: false,
      },
    ],
    "write one on a member task": [
      {
        kind: "write",
        concerns: [true],
        memberTask: true,
      },
    ],
    "edit the first": [{ kind: "edit", which: 0 }],
    "edit the third": [{ kind: "edit", which: 2 }],
    "the task leaves": [{ kind: "leave" }],
    "the task comes back": [{ kind: "come-back" }],
    "the task leaves and comes back": [
      { kind: "leave" },
      { kind: "come-back" },
    ],
    "pull one page of 1": [{ kind: "pull", size: 1, again: false, pages: 1 }],
    "pull all by 1": [PULL_ALL],
    "pull a page of 4 twice": [
      { kind: "pull", size: 4, again: true, pages: 1 },
    ],
    "miss a page of 4": [{ kind: "miss", size: 4 }],
    "start over": [{ kind: "replay" }],
    "turn the preference": [{ kind: "toggle" }],
  },
  history: ({ start, actions }) => ({
    before: start.before,
    actions: [...start.actions, ...actions.flat()],
  }),
  admissible: null,
  state: null,
});
