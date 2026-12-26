import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import {
  MEMBER_DOCUMENT_COPIES,
  type MemberDocumentCopiesPort,
} from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import {
  MEMBER_DOCUMENT_COPY_REPOSITORY,
  type MemberDocumentCopyRepositoryPort,
} from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import { MemberDocumentCopyAggregate } from "@repo/core/modules/team/domain/member-document-copy/member-document-copy.aggregate";
import { MemberDocumentUnavailableException } from "@repo/core/modules/team/domain/member-document/member-document.exceptions";
import { MemberDocumentCopyService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy.service";
import { MemberDocumentReaderService } from "@repo/core/modules/team/services/member-document-reader/member-document-reader.service";
import {
  MEMBER_DOCUMENT_SOURCE,
  type MemberDocumentSourcePort,
} from "@repo/core/modules/team/services/member-document/member-document-source.port";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import {
  databaseResetOf,
  resetWhenExhaustive,
} from "@repo/core/test-utils/bed-reset";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  bootTeam,
  connectTeam,
  TEAM_ORG,
  type TeamBed,
  theirDocument,
  theirTask,
  theirTaskId,
} from "@repo/core/test-utils/team-testing";
import * as fc from "fast-check";
import { afterAll, vi } from "vitest";

const NAMES = ["a.md", "b.md", "c.md"] as const;

type Name = (typeof NAMES)[number];

const TEXTS = ["# One\n", "# Two\n"] as const;

type Text = (typeof TEXTS)[number];

type Action =
  | { kind: "edit"; name: Name; text: Text }
  | { kind: "erase"; name: Name }
  | { kind: "task"; is: "live" | "archived" | "gone" }
  | { kind: "server"; up: boolean }
  | { kind: "lose"; name: Name }
  | { kind: "read"; name: Name; twice: boolean }
  | { kind: "path"; name: Name }
  | { kind: "pass" };

type History = Action[];

const FOLDER = ".verdikt/tasks/ship";
const STARTED = Date.UTC(2026, 10, 1, 10);
const STEP_MS = 1000;
const ANSWER_MS = 2;
const RUNS = 40;

const LAWS: Law[] = [
  {
    id: "reads-the-current-content",
    statement:
      "a member document reads as its current content, from its copy when the copy holds it, else from the server, asked once for two reads at once; it is refused when neither can give it, and is nothing when the task or the document is not there",
    authority:
      'team GLOSSARY: "takes them from the Member document copy of the document when the copy\'s row holds the document\'s content hash and the file still has it, else from the server", "answers null for a row it does not hold", "two reads of one content at once ask the server once"; ADR-0111 "The disk stays the truth at read time; the table is an index"',
  },
  {
    id: "a-read-keeps-a-copy-of-a-live-task-only",
    statement:
      "a content read from the server becomes the document's copy, a document of an archived task excepted, and only a live task's document has a path",
    authority:
      'team GLOSSARY: "A document of an archived task is read but never copied", "gives the path of a copy, copying the document first, or null when there is none to give"',
  },
  {
    id: "a-pass-leaves-only-current-copies",
    statement:
      "a pass removes every copy of a task that is not live and of a document the task no longer holds, then, when the server answers, copies each document that has no copy at its content hash",
    authority:
      'ADR-0111: "The pass removes the folder of every member task archived, deleted or gone from the mirror, and the copy of a document a live task no longer holds at its path", "The pass downloads [...] every document due"',
  },
  {
    id: "a-pull-touches-no-copy",
    statement:
      "a pulled row, a server that goes or returns and a file lost from the disk change no copy row by themselves",
    authority:
      'ADR-0111: "Removal is worked out from the database, not sent as an event"',
  },
];

const LIMITS =
  "One task, three small documents, no pass running while something else happens: the races, the writes that fail, the contents that do not match and the sweep at launch are covered by plain tests.";

const name = fc.constantFrom(...NAMES);

const histories: fc.Arbitrary<History> = fc.array(
  fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant("edit" as const),
        name,
        text: fc.constantFrom(...TEXTS),
      }),
    },
    fc.record({ kind: fc.constant("erase" as const), name }),
    fc.record({
      kind: fc.constant("task" as const),
      is: fc.constantFrom(
        "live" as const,
        "archived" as const,
        "gone" as const,
      ),
    }),
    fc.record({ kind: fc.constant("server" as const), up: fc.boolean() }),
    fc.record({ kind: fc.constant("lose" as const), name }),
    {
      weight: 3,
      arbitrary: fc.record({
        kind: fc.constant("read" as const),
        name,
        twice: fc.boolean(),
      }),
    },
    fc.record({ kind: fc.constant("path" as const), name }),
    {
      weight: 3,
      arbitrary: fc.record({ kind: fc.constant("pass" as const) }),
    },
  ),
  { maxLength: 16, size: "max" },
);

function hashOf(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

interface Simulation {
  observations: Observation[];
  states: string[];
}

function simulate(history: History): Simulation {
  const observations: Observation[] = [];
  const states: string[] = [];
  const documents = new Map<Name, Text>();
  const rows = new Map<Name, Text>();
  const files = new Map<Name, Text>();
  let task: "live" | "archived" | "gone" = "live";
  let up = true;

  const copy = (file: Name, text: Text): void => {
    rows.set(file, text);
    files.set(file, text);
  };
  const uncopy = (file: Name): void => {
    rows.delete(file);
    files.delete(file);
  };
  const obtain = (file: Name): { text: Text | null; asked: number } => {
    const text = documents.get(file);
    if (task === "gone" || text === undefined) {
      states.push("read a document that is not there");
      return { text: null, asked: 0 };
    }
    if (rows.get(file) === text && files.get(file) === text) {
      states.push(up ? "read a copy" : "read a copy offline");
      return { text, asked: 0 };
    }
    if (!up) {
      states.push("refused a document offline");
      return { text: null, asked: 1 };
    }
    if (task === "archived") {
      states.push("read a document of an archived task");
    } else {
      states.push(
        rows.has(file)
          ? "read over a stale or lost copy"
          : "read a cold document",
      );
      copy(file, text);
    }
    return { text, asked: 1 };
  };

  const pathAnswer = (file: Name): object => {
    const { text, asked } =
      task === "live" && documents.has(file)
        ? obtain(file)
        : { text: null, asked: 0 };
    return { path: text !== null, asked };
  };

  const pass = (): void => {
    for (const file of NAMES) {
      if (rows.has(file) && (task !== "live" || !documents.has(file))) {
        states.push("removed a copy");
        uncopy(file);
      }
    }
    if (task !== "live") files.clear();
    const due = [...documents].filter(
      ([file, text]) => task === "live" && rows.get(file) !== text,
    );
    if (due.length > 0) {
      states.push(up ? "copied in the background" : "held the copies");
    }
    if (up) for (const [file, text] of due) copy(file, text);
  };

  for (const action of history) {
    let answer: unknown = null;
    switch (action.kind) {
      case "edit":
        if (task === "gone") states.push("pulled a document before its task");
        documents.set(action.name, action.text);
        break;
      case "erase":
        documents.delete(action.name);
        break;
      case "task":
        task = action.is;
        if (task === "gone") documents.clear();
        break;
      case "server":
        up = action.up;
        break;
      case "lose":
        files.delete(action.name);
        break;
      case "read": {
        const known = task !== "gone" && documents.has(action.name);
        const { text, asked } = obtain(action.name);
        const read = known && text === null ? "unavailable" : text;
        answer = { read: action.twice ? [read, read] : [read], asked };
        break;
      }
      case "path":
        answer = pathAnswer(action.name);
        break;
      case "pass":
        pass();
        break;
    }
    observations.push({
      checkpoint: action.kind,
      value: {
        answer,
        rows: Object.fromEntries(
          [...rows].map(([file, text]) => [file, hashOf(text)]),
        ),
        files: Object.fromEntries(files),
      },
    });
  }
  return { observations, states };
}

interface CopiesBed {
  bed: TeamBed;
  directory: string;
  source: MemberDocumentSourcePort;
  reset: () => Promise<void>;
}

let booted: Promise<CopiesBed> | null = null;
let tasks = 0;

async function boot(): Promise<CopiesBed> {
  const directory = await mkdtemp(join(tmpdir(), "verdikt-copies-oracle-"));
  const bed = await bootTeam({ directory });
  await connectTeam(bed);
  bed.clock.set(new Date(STARTED));
  return {
    bed,
    directory,
    source: bed.module.get<symbol, MemberDocumentSourcePort>(
      MEMBER_DOCUMENT_SOURCE,
    ),
    reset: await resetWhenExhaustive(() => databaseResetOf(bed.module)),
  };
}

afterAll(async () => {
  if (booted === null) return;
  const { bed, directory } = await booted;
  await bed.module.close();
  await rm(directory, { recursive: true, force: true });
});

const driver: Driver<History> = async (history, observe) => {
  booted ??= boot();
  const { bed, source, reset } = await booted;
  const passes = bed.module.get(MemberDocumentCopyService);
  const documents = bed.module.get(MemberDocumentService);
  const reader = bed.module.get(MemberDocumentReaderService);
  const copies = bed.module.get<symbol, MemberDocumentCopiesPort>(
    MEMBER_DOCUMENT_COPIES,
  );
  const copyRows = bed.module.get<symbol, MemberDocumentCopyRepositoryPort>(
    MEMBER_DOCUMENT_COPY_REPOSITORY,
  );
  tasks += 1;
  const index = tasks;
  const taskId = theirTaskId(index);
  const placeOf = (file: Name) => ({ orgId: TEAM_ORG, taskId, file });
  const pull = (rows: {
    task?: Record<string, unknown>;
    document?: Record<string, unknown>;
  }) =>
    bed.team.applyRemote({
      orgId: TEAM_ORG,
      tasks: rows.task === undefined ? [] : [theirTask(index, rows.task)],
      documents: rows.document === undefined ? [] : [rows.document],
    });
  let up = true;
  let asked = 0;
  const fetching = vi
    .spyOn(source, "fetch")
    .mockImplementation(async ({ contentHash }) => {
      asked += 1;
      await delay(ANSWER_MS);
      if (!up) throw new MemberDocumentUnavailableException("down");
      const text = TEXTS.find((one) => hashOf(one) === contentHash);
      return text === undefined ? null : new TextEncoder().encode(text);
    });
  await pull({ task: {} });
  try {
    for (const [step, action] of history.entries()) {
      const at = new Date(STARTED + (step + 1) * STEP_MS).toISOString();
      let answer: unknown = null;
      asked = 0;
      switch (action.kind) {
        case "edit":
        case "erase": {
          const text = action.kind === "edit" ? action.text : TEXTS[0];
          await pull({
            document: theirDocument(
              index * NAMES.length + NAMES.indexOf(action.name),
              {
                taskId,
                path: `${FOLDER}/${action.name}`,
                contentHash: hashOf(text),
                size: text.length,
                updatedAt: at,
                deletedAt: action.kind === "edit" ? null : at,
              },
            ),
          });
          break;
        }
        case "task":
          await pull({
            task: {
              updatedAt: at,
              archivedAt: action.is === "archived" ? at : null,
              deletedAt: action.is === "gone" ? at : null,
            },
          });
          break;
        case "server":
          up = action.up;
          break;
        case "lose":
          await copies.remove(placeOf(action.name));
          break;
        case "read": {
          const read = await Promise.all(
            Array.from({ length: action.twice ? 2 : 1 }, () =>
              reader
                .read({ taskId, path: `${FOLDER}/${action.name}` })
                .then((file) => file?.content ?? null)
                .catch((error: unknown) =>
                  error instanceof ExceptionBase ? "unavailable" : "failed",
                ),
            ),
          );
          answer = { read, asked };
          break;
        }
        case "path": {
          const path = await documents.pathOf({
            taskId,
            path: `${FOLDER}/${action.name}`,
          });
          answer = { path: path !== null, asked };
          break;
        }
        case "pass":
          await passes.wake();
          break;
      }
      const rows = await copyRows.findByTask(taskId);
      const files: Record<string, string> = {};
      for (const file of NAMES) {
        const bytes = await copies.read(placeOf(file));
        if (bytes !== null) files[file] = new TextDecoder().decode(bytes);
      }
      observe(action.kind, {
        answer,
        rows: Object.fromEntries(
          rows.map(({ path, contentHash }) => [
            path.slice(FOLDER.length + 1),
            contentHash,
          ]),
        ),
        files,
      });
    }
  } finally {
    const at = new Date(STARTED + history.length * STEP_MS * 2).toISOString();
    await pull({ task: { updatedAt: at, deletedAt: at } });
    await passes.wake();
    fetching.mockRestore();
    await reset();
  }
};

function broken(change: () => { mockRestore: () => void }): Driver<History> {
  return async (history, observe) => {
    const spy = change();
    try {
      await driver(history, observe);
    } finally {
      spy.mockRestore();
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "member document copies",
  owns: [
    "packages/core/src/modules/team/services/member-document/member-document.service.ts",
    "packages/core/src/modules/team/services/member-document-copy/member-document-copy.service.ts",
    "packages/core/src/modules/team/domain/member-document-copy/member-document-copy.aggregate.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    edit: "a-pull-touches-no-copy",
    erase: "a-pull-touches-no-copy",
    task: "a-pull-touches-no-copy",
    server: "a-pull-touches-no-copy",
    lose: "a-pull-touches-no-copy",
    read: "reads-the-current-content",
    path: "a-read-keeps-a-copy-of-a-live-task-only",
    pass: "a-pass-leaves-only-current-copies",
  },
  histories,
  constructed: {
    "a copy that goes stale, is refused offline, then is copied again": [
      { kind: "edit", name: "a.md", text: "# One\n" },
      { kind: "read", name: "a.md", twice: true },
      { kind: "server", up: false },
      { kind: "read", name: "a.md", twice: false },
      { kind: "edit", name: "a.md", text: "# Two\n" },
      { kind: "read", name: "a.md", twice: false },
      { kind: "pass" },
      { kind: "server", up: true },
      { kind: "pass" },
      { kind: "path", name: "a.md" },
      { kind: "lose", name: "a.md" },
      { kind: "read", name: "a.md", twice: true },
    ],
    "a task archived, read, then live again": [
      { kind: "edit", name: "a.md", text: "# One\n" },
      { kind: "pass" },
      { kind: "task", is: "archived" },
      { kind: "pass" },
      { kind: "read", name: "a.md", twice: false },
      { kind: "path", name: "a.md" },
      { kind: "task", is: "live" },
      { kind: "pass" },
    ],
  },
  model: (history) => simulate(history).observations,
  driver,
  reach: {
    states: [
      "read a copy",
      "read a copy offline",
      "read a cold document",
      "read over a stale or lost copy",
      "read a document of an archived task",
      "read a document that is not there",
      "refused a document offline",
      "pulled a document before its task",
      "copied in the background",
      "held the copies",
      "removed a copy",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a copy row saved under the hash of nothing",
      laws: [
        "reads-the-current-content",
        "a-read-keeps-a-copy-of-a-live-task-only",
        "a-pass-leaves-only-current-copies",
      ],
      driver: broken(() =>
        vi
          .spyOn(MemberDocumentCopyAggregate.prototype, "contentHash", "get")
          .mockReturnValue("0".repeat(64)),
      ),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

const PULLED: History = [{ kind: "edit", name: "a.md", text: "# One\n" }];

exhaustiveSuite<History, History, Action>(ORACLE, {
  starts: {
    "no document": [],
    "a document with no copy": PULLED,
    "a document with its copy": [...PULLED, { kind: "pass" }],
  },
  actions: {
    "its content changes": { kind: "edit", name: "a.md", text: "# Two\n" },
    "its content is the first again": {
      kind: "edit",
      name: "a.md",
      text: "# One\n",
    },
    "another document comes": { kind: "edit", name: "b.md", text: "# One\n" },
    "it is deleted": { kind: "erase", name: "a.md" },
    "the task is live": { kind: "task", is: "live" },
    "the task is archived": { kind: "task", is: "archived" },
    "the task is gone": { kind: "task", is: "gone" },
    "the server goes": { kind: "server", up: false },
    "the server returns": { kind: "server", up: true },
    "its copy is lost": { kind: "lose", name: "a.md" },
    read: { kind: "read", name: "a.md", twice: false },
    "read twice at once": { kind: "read", name: "a.md", twice: true },
    "ask for its path": { kind: "path", name: "a.md" },
    pass: { kind: "pass" },
  },
  history: ({ start, actions }) => [...start, ...actions],
  admissible: null,
  state: null,
});
