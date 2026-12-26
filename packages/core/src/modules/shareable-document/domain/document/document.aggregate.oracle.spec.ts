import {
  DocumentAggregate,
  type DocumentContent,
  type DocumentWrite,
  type DocumentWriter,
  type NewDocumentInput,
} from "@repo/core/modules/shareable-document/domain/document/document.aggregate";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { ranked } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type WriterName = "personal" | "organisation";

type Untimed =
  | { kind: "write"; contentHash: string; writer: WriterName }
  | { kind: "remove"; writer: WriterName }
  | { kind: "follow"; writer: WriterName };

type Action = Untimed & { at: number };

interface History {
  at: number;
  actions: Action[];
}

const LATEST = 2_000_000;
const MAX_ACTIONS = 10;
const WRITERS: Record<WriterName, DocumentWriter> = {
  personal: { orgId: "local", owner: "local" },
  organisation: { orgId: "org-1", owner: "ada" },
};
const SIZES: Record<string, number> = { one: 3, two: 5 };
const ROW = {
  id: "document-1",
  taskId: "task-1",
  path: ".verdikt/tasks/fix/plan.md",
};

const LAWS: Law[] = [
  {
    id: "one-row-per-task-and-path",
    statement:
      "a document keeps its id, task, path and creation whatever is written, removed or moved",
    authority:
      'ADR-0100: "A row per task and path"; document.aggregate.spec "holds nothing once removed, so the same content written again brings it back"',
  },
  {
    id: "holds-its-last-content",
    statement:
      "a document holds the content it was last written with, and none once removed, until it is written again",
    authority:
      'ADR-0100: "a file removed is soft-deleted, and comes back to the same row"; document.aggregate.spec "holds the content it was last written with, and no other"',
  },
  {
    id: "carries-its-last-writer",
    statement:
      "a document carries the organisation and the owner it was last written under or moved to",
    authority:
      'ADR-0183: "a row carries its organisation from the moment it is written" and a task moves with its documents',
  },
  {
    id: "dates-each-write",
    statement: "a write and a removal date the document",
    authority:
      'document.aggregate.spec "holds nothing once removed", which expects updatedAt at the removal and at the write',
  },
];

interface Model {
  contentHash: string;
  deletedAt: number | null;
  writer: DocumentWriter;
}

function isPossible({ deletedAt }: Model, { kind }: Untimed): boolean {
  return kind !== "remove" || deletedAt === null;
}

function nextOf(model: Model, action: Action): Model {
  const writer = WRITERS[action.writer];
  if (action.kind === "write") {
    return { contentHash: action.contentHash, deletedAt: null, writer };
  }
  return action.kind === "remove"
    ? { ...model, deletedAt: action.at, writer }
    : { ...model, writer };
}

function created(): Model {
  return { contentHash: "one", deletedAt: null, writer: WRITERS.personal };
}

function possible(actions: readonly Action[]): Action[] {
  let model = created();
  return actions.filter((action) => {
    const isKept = isPossible(model, action);
    if (isKept) model = nextOf(model, action);
    return isKept;
  });
}

function observationsOf(model: Model, at: number): Observation[] {
  const { contentHash, deletedAt, writer } = model;
  const holds = (hash: string): boolean =>
    deletedAt === null && contentHash === hash;
  return [
    { checkpoint: "row", value: { ...ROW, createdAt: at } },
    {
      checkpoint: "content",
      value: {
        contentHash,
        size: SIZES[contentHash],
        deletedAt,
        isDeleted: deletedAt !== null,
        holds: [holds("one"), holds("two")],
      },
    },
    { checkpoint: "writer", value: writer },
  ];
}

function simulate({ at, actions }: History): {
  observations: Observation[];
  states: string[];
  model: Model;
} {
  let model = created();
  const states: string[] = [];
  const observations: Observation[] = [
    ...observationsOf(model, at),
    { checkpoint: "dated", value: at },
  ];
  for (const action of actions) {
    states.push(
      `${action.kind} while ${model.deletedAt === null ? "present" : "removed"}`,
    );
    model = nextOf(model, action);
    observations.push(...observationsOf(model, at));
    if (action.kind !== "follow") {
      observations.push({ checkpoint: "dated", value: action.at });
    }
  }
  return { observations, states, model };
}

type Create = (input: NewDocumentInput) => DocumentAggregate;

function play(document: DocumentAggregate, action: Action): void {
  const identity = WRITERS[action.writer];
  const at = new Date(action.at);
  switch (action.kind) {
    case "write":
      document.write(
        {
          contentHash: action.contentHash,
          size: SIZES[action.contentHash] ?? 0,
        },
        { identity, at },
      );
      return;
    case "remove":
      document.remove({ identity, at });
      return;
    case "follow":
      document.follow(identity);
      return;
  }
}

function driverWith(create: Create): Driver<History> {
  return ({ at, actions }, observe) => {
    const document = create({
      ...ROW,
      contentHash: "one",
      size: SIZES.one ?? 0,
      identity: WRITERS.personal,
      at: new Date(at),
    });
    const observeDocument = (): void => {
      observe("row", {
        id: document.id,
        taskId: document.taskId,
        path: document.path,
        createdAt: document.createdAt.getTime(),
      });
      observe("content", {
        contentHash: document.contentHash,
        size: document.size,
        deletedAt: document.deletedAt?.getTime() ?? null,
        isDeleted: document.deleted,
        holds: [document.holds("one"), document.holds("two")],
      });
      observe("writer", { orgId: document.orgId, owner: document.owner });
    };
    observeDocument();
    observe("dated", document.updatedAt.getTime());
    for (const action of actions) {
      play(document, action);
      observeDocument();
      if (action.kind !== "follow") {
        observe("dated", document.updatedAt.getTime());
      }
    }
  };
}

class StaysRemoved extends DocumentAggregate {
  public override write(content: DocumentContent, write: DocumentWrite): void {
    const { deletedAt } = this.props;
    super.write(content, write);
    this.props.deletedAt = deletedAt;
  }
}

class KeepsItsFirstWriter extends DocumentAggregate {
  public override follow({ orgId }: DocumentWriter): void {
    super.follow({ orgId, owner: this.owner });
  }
}

function createAs(
  Document: typeof StaysRemoved | typeof KeepsItsFirstWriter,
): Create {
  return ({ id, taskId, path, contentHash, size, identity, at }) =>
    new Document({
      id,
      props: { ...identity, taskId, path, contentHash, size, deletedAt: null },
      createdAt: at,
      updatedAt: at,
    });
}

const writer = fc.constantFrom<WriterName>("personal", "organisation");

const untimed: fc.Arbitrary<Untimed> = fc.oneof(
  fc.record({
    kind: fc.constant("write" as const),
    contentHash: fc.constantFrom("one", "two"),
    writer,
  }),
  fc.record({
    kind: fc.constantFrom("remove" as const, "follow" as const),
    writer,
  }),
);

function historyOf(actions: readonly Untimed[]): History {
  return {
    at: 1,
    actions: actions.map((action, index) => ({ ...action, at: index + 2 })),
  };
}

const ORACLE: Oracle<History> = {
  name: "shareable document",
  owns: [
    "packages/core/src/modules/shareable-document/domain/document/document.aggregate.ts",
  ],
  laws: LAWS,
  limits:
    "A removed document is not removed again, as the scan never does it. Whether a move alone dates the document is not observed, since no source says it.",
  checkpoints: {
    row: "one-row-per-task-and-path",
    content: "holds-its-last-content",
    writer: "carries-its-last-writer",
    dated: "dates-each-write",
  },
  histories: fc.record({
    at: fc.nat(LATEST),
    actions: fc
      .array(
        fc
          .tuple(untimed, fc.nat(LATEST))
          .map(([action, at]): Action => ({ ...action, at })),
        { maxLength: MAX_ACTIONS },
      )
      .map((actions) => possible(actions)),
  }),
  constructed: {
    "a file removed, moved with its task, then back with the same content":
      historyOf([
        { kind: "write", contentHash: "two", writer: "personal" },
        { kind: "remove", writer: "personal" },
        { kind: "follow", writer: "organisation" },
        { kind: "write", contentHash: "two", writer: "organisation" },
        { kind: "follow", writer: "personal" },
      ]),
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((input) => DocumentAggregate.create(input)),
  reach: {
    states: [
      "write while present",
      "write while removed",
      "remove while present",
      "follow while present",
      "follow while removed",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a file that comes back but stays removed",
      laws: ["holds-its-last-content"],
      driver: driverWith(createAs(StaysRemoved)),
    },
    {
      name: "a move that keeps the owner of before",
      laws: ["carries-its-last-writer"],
      driver: driverWith(createAs(KeepsItsFirstWriter)),
    },
  ],
};

oracleSuite(ORACLE);

const FIRST_INSTANT = 1_000_000;

function isInstant(value: number): boolean {
  return value >= FIRST_INSTANT;
}

exhaustiveSuite<History, number, Untimed>(ORACLE, {
  starts: { "a shared file": FIRST_INSTANT },
  actions: {
    "write one": { kind: "write", contentHash: "one", writer: "personal" },
    "write two": { kind: "write", contentHash: "two", writer: "personal" },
    "write two in the organisation": {
      kind: "write",
      contentHash: "two",
      writer: "organisation",
    },
    remove: { kind: "remove", writer: "personal" },
    "remove in the organisation": { kind: "remove", writer: "organisation" },
    "move to Personal": { kind: "follow", writer: "personal" },
    "move to the organisation": { kind: "follow", writer: "organisation" },
  },
  history: ({ start, actions }) => ({
    at: start,
    actions: actions.map((action, index) => ({
      ...action,
      at: start + index + 1,
    })),
  }),
  admissible: ({ actions }) =>
    possible(actions.map((action) => ({ ...action, at: 0 }))).length ===
    actions.length,
  state: {
    model: (history) => ranked(simulate(history).model, isInstant),
    observed: (trace) =>
      ranked(
        ["content", "writer"].map(
          (name) =>
            trace.findLast(({ checkpoint }) => checkpoint === name)?.value,
        ),
        isInstant,
      ),
  },
});
