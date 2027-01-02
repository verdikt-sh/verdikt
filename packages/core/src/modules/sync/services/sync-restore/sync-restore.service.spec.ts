import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import type {
  DocumentContent,
  ServerDocument,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  type SyncDocumentContents,
  SyncDocumentService,
} from "@repo/core/modules/sync/services/sync-document/sync-document.service";
import {
  type RestoreDocuments,
  type RestoreWorktrees,
  SyncRestoreService,
} from "@repo/core/modules/sync/services/sync-restore/sync-restore.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import type { PutBackFile } from "@repo/core/modules/worktree/worktree.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { documentContentHash } from "@repo/server-contract/document-content";
import { documentKindOf } from "@repo/server-contract/document-path";
import { beforeEach, describe, expect, it } from "vitest";

const TASK_ID = "0193f5a0-7c1e-7a00-8000-0000000000c1";

const FOLDER = ".verdikt/tasks/fix-login";

const MEMBER: WriteIdentity = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  owner: "0193f5a0-7c1e-7a00-8000-0000000000a1",
};

const UPDATED_AT = "2026-11-20T10:00:00.000Z";

interface Bed {
  connected: boolean;
  listFails: boolean;
  listed: ServerDocument[];
  contents: Map<string, DocumentContent>;
  broken: Set<string>;
  onDisk: Set<string>;
  unwritable: Set<string>;
  notTheTasks: Set<string>;
  refusedBytes: Set<string>;
  kept: Map<string, Uint8Array>;
  keptUnreadable: boolean;
  read: string[];
  given: PutBackFile[][];
  warnings: string[];
}

let bed: Bed;

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function serverHolds(
  path: string,
  content: string | Uint8Array,
): Promise<void> {
  const bytes = typeof content === "string" ? bytesOf(content) : content;
  const id = `doc-${bed.listed.length + 1}`;
  bed.listed.push({
    id,
    path,
    contentHash: await documentContentHash(bytes),
    size: bytes.byteLength,
    updatedAt: UPDATED_AT,
  });
  bed.contents.set(id, {
    kind: documentKindOf(path) ?? "other-file",
    bytes,
  });
}

const CONNECTION = {
  orgId: MEMBER.orgId,
  session: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
    token: "token",
    organisation: "Northwind",
    organisationId: MEMBER.orgId,
    documents: null,
    memberId: MEMBER.owner,
    email: "alex@northwind.dev",
    role: "member" as const,
  },
  link: "reachable" as const,
  incompatibility: null,
};

function sessionOf(): SyncSessionService {
  return new SyncSessionService(
    {
      sessionState: () =>
        Promise.resolve(bed.connected ? "signed-in" : "signed-out"),
      connections: () => Promise.resolve(bed.connected ? [CONNECTION] : []),
      connection: () => Promise.resolve(bed.connected ? CONNECTION : null),
      shownOrganisation: () =>
        Promise.resolve(bed.connected ? MEMBER.orgId : null),
      membership: () =>
        Promise.resolve(
          bed.connected
            ? { organisationId: MEMBER.orgId, memberId: MEMBER.owner }
            : null,
        ),
      pushMutations: () => Promise.reject(new Error("not used")),
      pullChanges: () => Promise.reject(new Error("not used")),
      watchPokes: () => Promise.resolve(null),
      putDocument: () => Promise.reject(new Error("not used")),
      listDocuments: ({ taskId }) =>
        bed.listFails
          ? Promise.reject(new Error("the server is unreachable"))
          : Promise.resolve(taskId === TASK_ID ? bed.listed : []),
      readDocument: ({ id }) => {
        bed.read.push(id);
        if (bed.broken.has(id)) {
          return Promise.reject(new Error("the server dropped the read"));
        }
        return Promise.resolve(bed.contents.get(id) ?? null);
      },
    },
    {
      localIdentity: () => Promise.resolve(MEMBER),
    },
    new ClockService(new FakeClockAdapter()),
    { child: () => ({ warn: () => undefined }) },
  );
}

const worktrees: RestoreWorktrees = {
  probeFiles: (_taskId, { paths }) =>
    Promise.resolve(
      paths.map((path) => (bed.onDisk.has(path) ? new Uint8Array() : null)),
    ),
  putBackFiles: ({ files }) => {
    bed.given.push([...files]);
    const written = files
      .map(({ path }) => path)
      .filter((path) => !bed.unwritable.has(path));
    for (const path of written) {
      bed.onDisk.add(path);
    }
    return Promise.resolve({ putBack: written, alreadyThere: [] });
  },
};

const documents: RestoreDocuments & SyncDocumentContents = {
  restorable: (taskId, listed) =>
    Promise.resolve(
      taskId === TASK_ID
        ? listed.filter(({ path }) => !bed.notTheTasks.has(path))
        : null,
    ),
  readKept: ({ path }) =>
    bed.keptUnreadable
      ? Promise.reject(new Error("the kept copy cannot be read"))
      : Promise.resolve(bed.kept.get(path) ?? null),
  accepts: async ({ path, contentHash }, bytes) =>
    !bed.refusedBytes.has(path) &&
    (await documentContentHash(bytes)) === contentHash,
};

function restores(): SyncRestoreService {
  const logger = {
    warn: (message: string) => bed.warnings.push(message),
    error: (message: string) => bed.warnings.push(message),
  };
  const logging = { child: () => logger };
  const server = new SyncDocumentService(
    sessionOf(),
    documents,
    { ownerOf: () => Promise.resolve(MEMBER) },
    logging,
  );
  return new SyncRestoreService(server, documents, worktrees, logging);
}

function givenPaths(): string[] {
  return bed.given.flat().map(({ path }) => path);
}

describe("SyncRestoreService.putBack", () => {
  beforeEach(() => {
    bed = {
      connected: true,
      listFails: false,
      listed: [],
      contents: new Map(),
      broken: new Set(),
      onDisk: new Set(),
      unwritable: new Set(),
      notTheTasks: new Set(),
      refusedBytes: new Set(),
      kept: new Map(),
      keptUnreadable: false,
      read: [],
      given: [],
      warnings: [],
    };
  });

  it("answers nothing and asks nothing in solo", async () => {
    bed.connected = false;
    await serverHolds(`${FOLDER}/plan.md`, "# Plan");

    await expect(restores().putBack(TASK_ID)).resolves.toBeNull();
    expect(bed.read).toEqual([]);
    expect(bed.given).toEqual([]);
  });

  it("puts back the documents the task's documents module names, with their bytes", async () => {
    await serverHolds(`${FOLDER}/plan.md`, "# Plan");
    await serverHolds(`${FOLDER}/review.html`, "<p>ok</p>");
    await serverHolds("README.md", "readme");
    bed.notTheTasks.add("README.md");

    const paths = await restores().putBack(TASK_ID);

    expect(paths).toEqual([`${FOLDER}/plan.md`, `${FOLDER}/review.html`]);
    expect(bed.read).toEqual(["doc-1", "doc-2"]);
    const plan = bed.given.flat().find(({ path }) => path.endsWith("plan.md"));
    expect(new TextDecoder().decode(plan?.content)).toBe("# Plan");
  });

  it("puts back an image and a PDF byte for byte", async () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00, 0xfe]);
    const pdf = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0xe2, 0xe3, 0x00]);
    await serverHolds(`${FOLDER}/shot.png`, png);
    await serverHolds(`${FOLDER}/spec.pdf`, pdf);

    const paths = await restores().putBack(TASK_ID);

    expect(paths).toEqual([`${FOLDER}/shot.png`, `${FOLDER}/spec.pdf`]);
    expect(bed.given.flat()).toEqual([
      { path: `${FOLDER}/shot.png`, content: png },
      { path: `${FOLDER}/spec.pdf`, content: pdf },
    ]);
  });

  it("skips a document whose bytes the documents module refuses", async () => {
    await serverHolds(`${FOLDER}/plan.md`, "# Plan");
    await serverHolds(`${FOLDER}/notes.md`, "notes");
    bed.refusedBytes.add(`${FOLDER}/plan.md`);

    const paths = await restores().putBack(TASK_ID);

    expect(paths).toEqual([`${FOLDER}/notes.md`]);
    expect(givenPaths()).toEqual([`${FOLDER}/notes.md`]);
    expect(bed.warnings).toContain(
      "a document of the server is not the one it listed",
    );
  });

  it("does not read a document already on disk, and counts it as there", async () => {
    await serverHolds(`${FOLDER}/plan.md`, "# Plan");
    await serverHolds(`${FOLDER}/notes.md`, "notes");
    bed.onDisk.add(`${FOLDER}/plan.md`);

    const paths = await restores().putBack(TASK_ID);

    expect(paths).toEqual([`${FOLDER}/plan.md`, `${FOLDER}/notes.md`]);
    expect(bed.read).toEqual(["doc-2"]);
    expect(givenPaths()).toEqual([`${FOLDER}/notes.md`]);
  });

  it("goes on with the other documents when one cannot be read", async () => {
    await serverHolds(`${FOLDER}/plan.md`, "# Plan");
    await serverHolds(`${FOLDER}/gone.md`, "gone");
    await serverHolds(`${FOLDER}/notes.md`, "notes");
    bed.broken.add("doc-1");
    bed.contents.delete("doc-2");

    const paths = await restores().putBack(TASK_ID);

    expect(paths).toEqual([`${FOLDER}/notes.md`]);
    expect(bed.read).toEqual(["doc-1", "doc-2", "doc-3"]);
  });

  it("puts back the other documents when the disk does not take one, and says which", async () => {
    await serverHolds(`${FOLDER}/plan.md`, "# Plan");
    await serverHolds(`${FOLDER}/notes.md`, "notes");
    bed.unwritable.add(`${FOLDER}/plan.md`);

    const paths = await restores().putBack(TASK_ID);

    expect(paths).toEqual([`${FOLDER}/notes.md`]);
    expect(bed.warnings).toContain(
      "a document of the server could not be written",
    );
  });

  it("answers nothing when the server cannot list the task's documents", async () => {
    await serverHolds(`${FOLDER}/plan.md`, "# Plan");
    bed.listFails = true;

    await expect(restores().putBack(TASK_ID)).resolves.toBeNull();
    expect(bed.read).toEqual([]);
  });

  it("takes from the kept copy what the server listed with the same content, and reads the rest", async () => {
    await serverHolds(`${FOLDER}/same.md`, "# Same");
    await serverHolds(`${FOLDER}/rewritten.md`, "# Rewritten since");
    await serverHolds(`${FOLDER}/cut.md`, "# Cut short");
    await serverHolds(`${FOLDER}/unkept.md`, "# Not kept");
    bed.kept.set(`${FOLDER}/same.md`, bytesOf("# Same"));
    bed.kept.set(`${FOLDER}/rewritten.md`, bytesOf("# As archived"));
    bed.kept.set(`${FOLDER}/cut.md`, bytesOf("# Cut"));

    const paths = await restores().putBack(TASK_ID);

    expect(bed.read.toSorted()).toEqual(["doc-2", "doc-3", "doc-4"]);
    expect(paths).toHaveLength(4);
    expect(
      bed.given.flat().map(({ content }) => new TextDecoder().decode(content)),
    ).toEqual(["# Same", "# Rewritten since", "# Cut short", "# Not kept"]);
  });

  it("reads every document when the kept copy cannot be read", async () => {
    await serverHolds(`${FOLDER}/plan.md`, "# Plan");
    bed.keptUnreadable = true;

    await expect(restores().putBack(TASK_ID)).resolves.toEqual([
      `${FOLDER}/plan.md`,
    ]);
    expect(bed.read).toEqual(["doc-1"]);
  });

  it("puts back nothing older when a rewritten document cannot be read, and leaves it to the kept copy as without a server", async () => {
    await serverHolds(`${FOLDER}/plan.md`, "# Rewritten since");
    bed.kept.set(`${FOLDER}/plan.md`, bytesOf("# As archived"));
    bed.broken.add("doc-1");

    await expect(restores().putBack(TASK_ID)).resolves.toEqual([]);
    expect(bed.given.flat()).toEqual([]);
    expect(bed.warnings).toContain("the server did not give a document back");
  });

  it("answers nothing for a task without a worktree", async () => {
    await expect(restores().putBack("no-worktree")).resolves.toBeNull();
  });
});
