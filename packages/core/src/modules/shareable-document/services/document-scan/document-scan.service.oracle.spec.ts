import { createHash } from "node:crypto";

import type { SyncWriter } from "@repo/core/libs/sync/sync-outbox";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { DocumentAggregate } from "@repo/core/modules/shareable-document/domain/document/document.aggregate";
import {
  taskBedResetOf,
  resetWhenExhaustive,
} from "@repo/core/test-utils/bed-reset";
import {
  bootDocuments,
  type DocumentBed,
  documentRowsOf,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import { keepRulesFresh } from "@repo/core/test-utils/sending-testing";
import type { DocumentSettings } from "@repo/server-contract/document-path";
import * as fc from "fast-check";
import { afterAll, vi } from "vitest";

const NAMES = ["a.md", "b.html", "variants/terse/c.md"] as const;

const NO_DOCUMENTS = ["research/a.md", "variants/terse/deep/a.md"] as const;

type Name = (typeof NAMES)[number];

const CONTENTS = {
  one: new TextEncoder().encode("# One"),
  two: new TextEncoder().encode("# Two, longer"),
  large: new TextEncoder().encode("x".repeat(100)),
  binary: new Uint8Array([35, 0, 1]),
} as const;

type NoDocument = (typeof NO_DOCUMENTS)[number];

type Content = keyof typeof CONTENTS;

type Limit = "tight" | "wide";

type Action =
  | { kind: "write"; name: Name; content: Content }
  | { kind: "writeElsewhere"; name: NoDocument }
  | { kind: "delete"; name: Name }
  | { kind: "rename"; name: Name; to: Name }
  | { kind: "empty" }
  | { kind: "drop" }
  | { kind: "refuse"; name: Name }
  | { kind: "follow"; limit: Limit }
  | { kind: "scan"; twice: boolean };

type History = Action[];

const MAX_BYTES: Record<Limit, number> = { tight: 50, wide: 1000 };

const ORG_ID = "0190a3c2-7b1e-7c00-8000-00000000a001";
const OWNER = "0190a3c2-7b1e-7c00-8000-00000000b001";
const WRITER: SyncWriter = { orgId: ORG_ID, owner: OWNER };
const STARTED = Date.UTC(2026, 10, 1, 10);
const STEP_MS = 1000;
const RUNS = 35;

const LAWS: Law[] = [
  {
    id: "rows-follow-the-files",
    statement:
      "after a scan, each document of the task folder, a file of it or of one variants/<slug>/ folder in it and nothing deeper, whose content is kept has one live row with the hash and the size of that content, and a document gone from a folder still there has its row soft-deleted",
    authority:
      'ADR-0100: "hashes them and writes a row when the hash changed; a file removed is soft-deleted, and comes back to the same row"; shareable-document GLOSSARY "Scan"; ADR-0225: "A task document is a file of the task folder, or a file of one `variants/<slug>/` folder in it", "Nothing deeper counts, and no other subfolder"',
  },
  {
    id: "a-gone-folder-writes-nothing",
    statement: "a scan of a task folder that is gone changes no row",
    authority:
      'ADR-0100: "A folder that is gone writes nothing, so a worktree removed outside Verdikt never deletes the server\'s copy"',
  },
  {
    id: "a-refused-content-is-not-sent",
    statement:
      "a file too large for the settings or that is not text writes no row and leaves the row it had; a content the server refused goes up again only once the file changes or the settings do",
    authority:
      'shareable-document GLOSSARY: "refuses, without reading it, a file the settings do not keep", "marks a file whose content the server refuses as refused [...], so it is tried again only once it changes", "when the settings change, the scans forget the refused stamps of the organisation\'s tasks and scan them again"',
  },
];

const LIMITS =
  "One task of one organisation, files written with a new time at each write. Which kinds the settings keep, moves between organisations, the inventory and a file rewritten while it is read are covered by plain tests.";

const name = fc.constantFrom(...NAMES);

const histories: fc.Arbitrary<History> = fc.array(
  fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant("write" as const),
        name,
        content: fc.constantFrom<Content>(
          "one",
          "one",
          "two",
          "large",
          "binary",
        ),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({ kind: fc.constant("delete" as const), name }),
    },
    fc.record({
      kind: fc.constant("writeElsewhere" as const),
      name: fc.constantFrom(...NO_DOCUMENTS),
    }),
    fc.record({ kind: fc.constant("rename" as const), name, to: name }),
    fc.record({ kind: fc.constant("empty" as const) }),
    fc.record({ kind: fc.constant("drop" as const) }),
    fc.record({ kind: fc.constant("refuse" as const), name }),
    fc.record({
      kind: fc.constant("follow" as const),
      limit: fc.constantFrom<Limit>("tight", "wide"),
    }),
    {
      weight: 6,
      arbitrary: fc.record({
        kind: fc.constant("scan" as const),
        twice: fc.boolean(),
      }),
    },
  ),
  { maxLength: 24, size: "max" },
);

interface FileModel {
  content: Content;
  written: number;
}

interface RowModel {
  content: Content;
  live: boolean;
  createdAt: number;
  updatedAt: number;
  revision: number;
}

function rewriteOf(row: RowModel, content: Content): string {
  if (!row.live) return "brought a row back";
  return row.content === content
    ? "sent a refused content again"
    : "rewrote a row";
}

interface Simulation {
  observations: Observation[];
  states: string[];
}

function hashOf(content: Content): string {
  return createHash("sha256").update(CONTENTS[content]).digest("hex");
}

function settingsOf(limit: Limit): DocumentSettings {
  return { keptKinds: ["markdown", "html"], maxBytes: MAX_BYTES[limit] };
}

function checkpointOf(action: Action, present: boolean): string {
  return action.kind === "scan" && !present ? "scan-gone" : action.kind;
}

function simulate(history: History): Simulation {
  const observations: Observation[] = [];
  const states: string[] = [];
  const files = new Map<Name, FileModel>();
  const seen = new Map<Name, { written: number; refused: boolean }>();
  const rows = new Map<Name, RowModel>();
  let present = true;
  let limit: Limit = "tight";

  const leave = (at: number): void => {
    for (const [file, row] of rows) {
      if (row.live && !files.has(file)) {
        states.push("deleted a row");
        row.live = false;
        row.updatedAt = at;
        row.revision += 1;
      }
    }
    for (const file of seen.keys()) {
      if (!files.has(file)) seen.delete(file);
    }
  };

  const scan = (at: number): void => {
    if (!present) {
      states.push("scanned a gone folder");
      return;
    }
    for (const [file, { content, written }] of files) {
      const known = seen.get(file) ?? null;
      if (known?.written === written) continue;
      const refused =
        content === "binary" || CONTENTS[content].byteLength > MAX_BYTES[limit];
      seen.set(file, { written, refused });
      const row = rows.get(file) ?? null;
      if (refused) {
        states.push(row === null ? "held a new file" : "held a rewritten file");
      } else if (row === null) {
        states.push("wrote a new row");
        rows.set(file, {
          content,
          live: true,
          createdAt: at,
          updatedAt: at,
          revision: 1,
        });
      } else if (
        row.live &&
        row.content === content &&
        known?.refused === false
      ) {
        states.push("read an unchanged content");
      } else {
        states.push(rewriteOf(row, content));
        row.content = content;
        row.live = true;
        row.updatedAt = at;
        row.revision += 1;
      }
    }
    leave(at);
  };

  const move = (from: Name, to: Name): void => {
    const moved = files.get(from);
    if (moved === undefined) return;
    files.delete(from);
    files.set(to, moved);
  };

  for (const [index, action] of history.entries()) {
    const at = STARTED + (index + 1) * STEP_MS;
    switch (action.kind) {
      case "write":
        present = true;
        files.set(action.name, { content: action.content, written: at });
        break;
      case "writeElsewhere":
        present = true;
        states.push("wrote a file that is no document");
        break;
      case "delete":
        files.delete(action.name);
        break;
      case "rename":
        move(action.name, action.to);
        break;
      case "empty":
        files.clear();
        present = true;
        break;
      case "drop":
        files.clear();
        present = false;
        break;
      case "refuse": {
        const known = seen.get(action.name);
        if (known !== undefined) {
          known.refused = true;
          states.push("refused by the server");
        }
        break;
      }
      case "follow":
        if (action.limit !== limit) {
          limit = action.limit;
          const refused = [...seen].filter(([, one]) => one.refused);
          for (const [file] of refused) seen.delete(file);
          if (refused.length > 0) {
            states.push("scanned again for new settings");
            scan(at);
          }
        }
        break;
      case "scan":
        scan(at);
        break;
    }
    observations.push({
      checkpoint: checkpointOf(action, present),
      value: Object.fromEntries(
        [...rows].map(([file, row]) => [
          file,
          {
            hash: hashOf(row.content),
            size: CONTENTS[row.content].byteLength,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            deletedAt: row.live ? null : row.updatedAt,
            revision: row.revision,
          },
        ]),
      ),
    });
  }
  return { observations, states };
}

interface SharedBed {
  bed: DocumentBed;
  reset: () => Promise<void>;
}

let booted: Promise<SharedBed> | null = null;
let tasks = 0;

async function boot(): Promise<SharedBed> {
  const bed = await bootDocuments();
  keepRulesFresh(bed.module);
  await bed.module.get(PreferenceService).attachOrganisation(WRITER);
  await bed.shareable.syncOutboxes()[0]?.open(ORG_ID);
  return { bed, reset: await resetWhenExhaustive(() => taskBedResetOf(bed)) };
}

afterAll(async () => {
  await (await booted)?.bed.module.close();
});

async function rename({
  bed,
  slug,
  from,
  to,
}: {
  bed: DocumentBed;
  slug: string;
  from: Name;
  to: Name;
}): Promise<void> {
  const folder = bed.taskFolderOf(slug);
  const worktree = bed.worktreeOf(slug);
  const at = bed.disk.modifiedAt.get(`${folder}/${from}`);
  const moved = await bed.disk.readFile({
    worktree,
    path: `${folder}/${from}`.slice(worktree.length + 1),
    maxBytes: MAX_BYTES.wide,
    sniffBytes: 0,
  });
  if (moved === null || at === undefined) return;
  bed.disk.files.delete(`${folder}/${from}`);
  bed.disk.writeBytes({ path: `${folder}/${to}`, bytes: moved.bytes, at });
}

async function emptyTask({
  bed,
  taskId,
  folder,
}: {
  bed: DocumentBed;
  taskId: string;
  folder: string;
}): Promise<void> {
  bed.disk.dropFolder(folder);
  bed.disk.makeFolder(folder);
  await bed.shareable.scan(taskId);
  const outbox = bed.shareable.syncOutboxes()[0];
  const waiting = (await outbox?.outboxPage(WRITER, NAMES.length + 1)) ?? [];
  await outbox?.drop(
    WRITER,
    waiting.map(({ args }) => args.id),
  );
}

const driver: Driver<History> = async (history, observe) => {
  booted ??= boot();
  const { bed, reset } = await booted;
  tasks += 1;
  const taskId = documentTaskId(tasks);
  const slug = `task-${String(tasks)}`;
  const folder = bed.taskFolderOf(slug);
  await bed.shareable.follow(ORG_ID, settingsOf("tight"));
  bed.clock.set(new Date(STARTED));
  await bed.createTask({
    index: tasks,
    title: `Task ${String(tasks)}`,
    orgId: ORG_ID,
  });
  await bed.settled();
  const initial = `${folder.slice(folder.indexOf(".verdikt"))}/task.md`;
  const outbox = bed.shareable.syncOutboxes()[0];
  await emptyTask({ bed, taskId, folder });

  for (const [index, action] of history.entries()) {
    const at = new Date(STARTED + (index + 1) * STEP_MS);
    bed.clock.set(at);
    switch (action.kind) {
      case "write":
        bed.disk.makeFolder(folder);
        bed.disk.writeBytes({
          path: `${folder}/${action.name}`,
          bytes: CONTENTS[action.content],
          at,
        });
        break;
      case "writeElsewhere":
        bed.disk.makeFolder(folder);
        bed.disk.writeBytes({
          path: `${folder}/${action.name}`,
          bytes: CONTENTS.one,
          at,
        });
        break;
      case "delete":
        bed.disk.files.delete(`${folder}/${action.name}`);
        break;
      case "rename":
        await rename({ bed, slug, from: action.name, to: action.to });
        break;
      case "empty":
      case "drop":
        bed.disk.dropFolder(folder);
        if (action.kind === "empty") bed.disk.makeFolder(folder);
        break;
      case "refuse":
        await bed.shareable.refuse({
          taskId,
          path: initial.replace("task.md", action.name),
          notShared: "size",
        });
        break;
      case "follow":
        await bed.shareable.follow(ORG_ID, settingsOf(action.limit));
        break;
      case "scan":
        await Promise.all(
          Array.from({ length: action.twice ? 2 : 1 }, () =>
            bed.shareable.scan(taskId),
          ),
        );
        break;
    }
    const present = await bed.disk.presence(folder);
    const queued = new Map(
      ((await outbox?.outboxPage(WRITER, NAMES.length + 1)) ?? [])
        .filter(({ args }) => args.taskId === taskId)
        .map(({ args, revision }) => [args.path, revision]),
    );
    const rows = (await documentRowsOf(bed, taskId)).filter(
      ({ path }) => path !== initial,
    );
    observe(
      checkpointOf(action, present === "present"),
      Object.fromEntries(
        rows.map((row) => [
          row.path.slice(initial.length - "task.md".length),
          {
            hash: row.contentHash,
            size: row.size,
            createdAt: row.createdAt.getTime(),
            updatedAt: row.updatedAt.getTime(),
            deletedAt: row.deletedAt?.getTime() ?? null,
            revision: queued.get(row.path) ?? null,
          },
        ]),
      ),
    );
  }
  await emptyTask({ bed, taskId, folder });
  await reset();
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
  name: "document scan",
  owns: [
    "packages/core/src/modules/shareable-document/services/document-scan/document-scan.service.ts",
    "packages/core/src/modules/shareable-document/domain/document/document.aggregate.ts",
    "packages/core/src/modules/shareable-document/services/document-files/document-files.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    writeElsewhere: "rows-follow-the-files",
    write: "rows-follow-the-files",
    delete: "rows-follow-the-files",
    rename: "rows-follow-the-files",
    empty: "rows-follow-the-files",
    drop: "a-gone-folder-writes-nothing",
    scan: "rows-follow-the-files",
    "scan-gone": "a-gone-folder-writes-nothing",
    refuse: "a-refused-content-is-not-sent",
    follow: "a-refused-content-is-not-sent",
  },
  histories,
  constructed: {
    "a document rewritten, then written again as it was": [
      { kind: "write", name: "a.md", content: "one" },
      { kind: "scan", twice: false },
      { kind: "write", name: "a.md", content: "two" },
      { kind: "scan", twice: false },
      { kind: "write", name: "a.md", content: "two" },
      { kind: "scan", twice: false },
      { kind: "refuse", name: "a.md" },
      { kind: "write", name: "a.md", content: "two" },
      { kind: "scan", twice: false },
    ],
    "a document deleted, then written again with the same content": [
      { kind: "write", name: "a.md", content: "one" },
      { kind: "scan", twice: false },
      { kind: "delete", name: "a.md" },
      { kind: "scan", twice: false },
      { kind: "write", name: "a.md", content: "one" },
      { kind: "scan", twice: true },
    ],
    "a folder that goes, then comes back with another document": [
      { kind: "write", name: "a.md", content: "one" },
      { kind: "scan", twice: false },
      { kind: "drop" },
      { kind: "scan", twice: false },
      { kind: "write", name: "b.html", content: "two" },
      { kind: "scan", twice: false },
    ],
    "a content the server refused, then new settings": [
      { kind: "write", name: "a.md", content: "one" },
      { kind: "scan", twice: false },
      { kind: "write", name: "a.md", content: "one" },
      { kind: "scan", twice: false },
      { kind: "refuse", name: "a.md" },
      { kind: "scan", twice: false },
      { kind: "follow", limit: "wide" },
      { kind: "write", name: "a.md", content: "binary" },
      { kind: "scan", twice: false },
    ],
  },
  model: (history) => simulate(history).observations,
  driver,
  reach: {
    states: [
      "wrote a new row",
      "rewrote a row",
      "sent a refused content again",
      "brought a row back",
      "deleted a row",
      "read an unchanged content",
      "held a new file",
      "held a rewritten file",
      "refused by the server",
      "scanned again for new settings",
      "scanned a gone folder",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a document gone from its folder that stays shared",
      laws: ["rows-follow-the-files"],
      driver: broken(() =>
        vi
          .spyOn(DocumentAggregate.prototype, "remove")
          .mockReturnValue(undefined),
      ),
    },
    {
      name: "a write that keeps the content the row had",
      laws: ["rows-follow-the-files", "a-refused-content-is-not-sent"],
      driver: broken(() =>
        vi
          .spyOn(DocumentAggregate.prototype, "write")
          .mockReturnValue(undefined),
      ),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

const WRITTEN: History = [
  { kind: "write", name: "a.md", content: "one" },
  { kind: "scan", twice: false },
];

exhaustiveSuite<History, History, Action>(ORACLE, {
  starts: {
    "an empty folder": [],
    "a document scanned": WRITTEN,
    "a document the server refused": [
      ...WRITTEN,
      { kind: "refuse", name: "a.md" },
    ],
  },
  actions: {
    "write it as it was": { kind: "write", name: "a.md", content: "one" },
    "write it anew": { kind: "write", name: "a.md", content: "two" },
    "write it too large": { kind: "write", name: "a.md", content: "large" },
    "write it as no text": { kind: "write", name: "a.md", content: "binary" },
    "write another document": {
      kind: "write",
      name: "b.html",
      content: "one",
    },
    "write a document of a variant": {
      kind: "write",
      name: "variants/terse/c.md",
      content: "one",
    },
    "write a file too deep to be a document": {
      kind: "writeElsewhere",
      name: "variants/terse/deep/a.md",
    },
    "delete it": { kind: "delete", name: "a.md" },
    "rename it": { kind: "rename", name: "a.md", to: "b.html" },
    "rename the other over it": { kind: "rename", name: "b.html", to: "a.md" },
    "empty the folder": { kind: "empty" },
    "drop the folder": { kind: "drop" },
    "the server refuses it": { kind: "refuse", name: "a.md" },
    "the settings keep larger files": { kind: "follow", limit: "wide" },
    "the settings keep smaller files": { kind: "follow", limit: "tight" },
    scan: { kind: "scan", twice: false },
    "scan twice at once": { kind: "scan", twice: true },
  },
  history: ({ start, actions }) => [...start, ...actions],
  admissible: null,
  state: null,
});
