import { MemberDocumentEntity } from "@repo/core/modules/team/domain/member-task/member-document/member-document.entity";
import { MemberTaskAggregate } from "@repo/core/modules/team/domain/member-task/member-task.aggregate";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Action {
  kind: "receive" | "remove";
  document: string;
  contentHash: string;
}

interface History {
  held: string[];
  actions: Action[];
}

const DOCUMENTS = ["plan", "spec", "tasks"];
const HASHES = ["one", "two"];
const AT = new Date(1_700_000_000_000);
const FACTS = {
  orgId: "org-1",
  owner: "member-1",
  title: "Fix the sync",
  repoName: "platform",
  repoRemote: "github.com/acme/platform",
  branch: "ada/fix",
  state: "on",
  archivedAt: null,
} as const;

const LAWS: Law[] = [
  {
    id: "holds-the-last-of-each-document",
    statement:
      "a member task holds each document once, as last received, and none it removed",
    authority:
      'team GLOSSARY "Member task": "as the server last handed it to this device"; member-task.aggregate.spec "replaces the document it held by the one it receives and keeps the others"',
  },
  {
    id: "tells-what-to-write",
    statement:
      "the documents received are those received last and still held, and the documents removed those not received since",
    authority:
      'member-task.aggregate.spec "removes a document it received, and only that one" and "no longer removes a document received again"',
  },
  {
    id: "keeps-its-facts",
    statement: "what its documents become changes nothing else of the task",
    authority:
      'team GLOSSARY "Member document": "The row of a document of a Member task", apart from the task itself',
  },
];

interface Model {
  held: Record<string, string>;
  last: Record<string, Action["kind"]>;
}

function sorted(record: Record<string, string>): [string, string][] {
  return Object.entries(record).toSorted(([a], [b]) => (a < b ? -1 : 1));
}

function simulate({ held, actions }: History): {
  observations: Observation[];
  states: string[];
  model: Model;
} {
  const states: string[] = [];
  const observations: Observation[] = [];
  let model: Model = {
    held: Object.fromEntries(held.map((id) => [id, "one"])),
    last: {},
  };
  for (const { kind, document, contentHash } of actions) {
    states.push(
      `${kind} one ${document in model.held ? "held" : "not held"}, ${
        document in model.last
          ? `last to ${model.last[document] ?? ""}`
          : "untouched"
      }`,
    );
    const others = Object.fromEntries(
      Object.entries(model.held).filter(([id]) => id !== document),
    );
    model = {
      held:
        kind === "receive" ? { ...others, [document]: contentHash } : others,
      last: { ...model.last, [document]: kind },
    };
    const touched = (one: Action["kind"]): string[] =>
      sorted(model.last)
        .filter(([, last]) => last === one)
        .map(([id]) => id);
    observations.push(
      { checkpoint: "held", value: sorted(model.held) },
      {
        checkpoint: "to write",
        value: {
          received: touched("receive").map((id) => [id, model.held[id]]),
          removed: touched("remove"),
        },
      },
    );
  }
  observations.push({ checkpoint: "facts", value: { id: "task-1", ...FACTS } });
  return { observations, states, model };
}

function documentOf(id: string, contentHash: string): MemberDocumentEntity {
  return new MemberDocumentEntity({
    id,
    props: {
      orgId: FACTS.orgId,
      owner: FACTS.owner,
      taskId: "task-1",
      path: `${id}.md`,
      contentHash,
      size: 3,
    },
    createdAt: AT,
    updatedAt: AT,
  });
}

function pairsOf(
  documents: readonly MemberDocumentEntity[],
): [string, string][] {
  return documents
    .map(({ id, contentHash }): [string, string] => [id, contentHash])
    .toSorted(([a], [b]) => (a < b ? -1 : 1));
}

function driverWith(Task: typeof MemberTaskAggregate): Driver<History> {
  return ({ held, actions }, observe) => {
    const task = new Task({
      id: "task-1",
      props: { ...FACTS, documents: held.map((id) => documentOf(id, "one")) },
      createdAt: AT,
      updatedAt: AT,
    });
    for (const { kind, document, contentHash } of actions) {
      if (kind === "receive") task.receive(documentOf(document, contentHash));
      else task.remove(document);
      observe("held", pairsOf(task.documents));
      observe("to write", {
        received: pairsOf(task.receivedDocuments),
        removed: task.removedDocuments.toSorted(),
      });
    }
    observe("facts", {
      id: task.id,
      orgId: task.orgId,
      owner: task.owner,
      title: task.title,
      repoName: task.repoName,
      repoRemote: task.repoRemote,
      branch: task.branch,
      state: task.state,
      archivedAt: task.archivedAt,
    });
  };
}

class KeepsTheOldRow extends MemberTaskAggregate {
  public override receive(document: MemberDocumentEntity): void {
    const before = this.props.documents;
    super.receive(document);
    this.props.documents = [...before, document];
  }
}

class ForgetsNoRemoval extends MemberTaskAggregate {
  readonly #everRemoved = new Set<string>();

  public override get removedDocuments(): readonly string[] {
    return [...this.#everRemoved];
  }

  public override remove(documentId: string): void {
    super.remove(documentId);
    this.#everRemoved.add(documentId);
  }
}

const ORACLE: Oracle<History> = {
  name: "member task",
  owns: [
    "packages/core/src/modules/team/domain/member-task/member-task.aggregate.ts",
  ],
  laws: LAWS,
  limits:
    "Documents are compared by id, since no source orders them. Which page of the server's rows reaches a task is the team service's.",
  checkpoints: {
    held: "holds-the-last-of-each-document",
    "to write": "tells-what-to-write",
    facts: "keeps-its-facts",
  },
  histories: fc.record({
    held: fc.subarray(DOCUMENTS),
    actions: fc.array(
      fc.record({
        kind: fc.constantFrom("receive" as const, "remove" as const),
        document: fc.constantFrom(...DOCUMENTS),
        contentHash: fc.constantFrom(...HASHES),
      }),
      { maxLength: 10 },
    ),
  }),
  constructed: {
    "one pull that writes, removes and writes a document again": {
      held: ["plan", "spec"],
      actions: [
        { kind: "receive", document: "spec", contentHash: "two" },
        { kind: "remove", document: "spec", contentHash: "one" },
        { kind: "receive", document: "spec", contentHash: "one" },
        { kind: "remove", document: "plan", contentHash: "one" },
        { kind: "remove", document: "tasks", contentHash: "one" },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(MemberTaskAggregate),
  reach: {
    states: ["receive", "remove"].flatMap((kind) => [
      `${kind} one held, untouched`,
      `${kind} one not held, untouched`,
      `${kind} one held, last to receive`,
      `${kind} one not held, last to remove`,
    ]),
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a document received beside the row it replaces",
      laws: ["holds-the-last-of-each-document"],
      driver: driverWith(KeepsTheOldRow),
    },
    {
      name: "a removal that outlives the document's return",
      laws: ["tells-what-to-write"],
      driver: driverWith(ForgetsNoRemoval),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, string[], Action>(ORACLE, {
  starts: { "no document": [], "one document": ["plan"] },
  actions: Object.fromEntries(
    ["plan", "spec"].flatMap((document) => [
      ...HASHES.map((contentHash): [string, Action] => [
        `receive ${document} ${contentHash}`,
        { kind: "receive", document, contentHash },
      ]),
      [
        `remove ${document}`,
        { kind: "remove", document, contentHash: "one" },
      ] satisfies [string, Action],
    ]),
  ),
  history: ({ start, actions }) => ({ held: start, actions: [...actions] }),
  admissible: null,
  state: {
    model: (history) => simulate(history).model,
    observed: (trace) =>
      trace.length === 1
        ? "nothing yet"
        : trace.slice(-3, -1).map(({ value }) => value),
  },
});
