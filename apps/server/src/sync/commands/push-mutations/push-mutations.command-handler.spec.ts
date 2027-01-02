import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DEFAULT_DOCUMENT_SETTINGS } from "@repo/server-contract/document-path";
import { beforeEach, describe, expect, it } from "vitest";

import type { AccountsService } from "~/accounts/accounts.service";
import type { DocumentsService } from "~/documents/documents.service";
import type { StorageService } from "~/storage/storage.service";
import { PushMutationsCommand } from "~/sync/commands/push-mutations/push-mutations.command";
import { PushMutationsCommandHandler } from "~/sync/commands/push-mutations/push-mutations.command-handler";
import type {
  Applied,
  MutationToApply,
  RefusalToRecord,
  SyncRepositoryPort,
} from "~/sync/database/sync.repository.port";
import { MutationOutOfOrderException } from "~/sync/domain/sync.exceptions";
import type { DocumentBlobsService } from "~/sync/services/document-blobs.service";

const NOW = new Date("2026-11-01T10:00:00.000Z");

const ID = "01970000-0000-7000-8000-000000000001";

const HASH = "a".repeat(64);

const ROW = {
  id: ID,
  visibility: "organization",
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  deletedAt: null,
};

const ARGS = {
  "task.save": {
    ...ROW,
    title: "Fix the login",
    repoName: "verdikt",
    branch: "fix/login",
    position: 1,
    state: "on",
    pinned: false,
    archivedAt: null,
    archivedDocuments: null,
  },
  "document.save": {
    ...ROW,
    taskId: ID,
    path: ".verdikt/tasks/a/plan.md",
    contentHash: HASH,
    size: 10,
  },
  "commentThread.save": {
    ...ROW,
    taskId: ID,
    path: "docs/plan.md",
    anchor: { unit: "block", exact: "The plan", prefix: null, suffix: null },
    resolvedAt: null,
    resolvedBy: null,
  },
  "comment.save": { ...ROW, threadId: ID, body: "Good", editedAt: null },
} as const;

class FakeSync {
  public readonly applied: MutationToApply[] = [];

  public readonly refused: RefusalToRecord[] = [];

  public answers: Applied[] = [];

  public last = 0;

  public apply(toApply: MutationToApply): Promise<Applied> {
    if (toApply.mutationId > this.last + 1) {
      return Promise.reject(new MutationOutOfOrderException(this.last));
    }
    this.applied.push(toApply);
    this.last = toApply.mutationId;
    return Promise.resolve(
      this.answers.shift() ?? {
        status: "applied",
        reached: this.last,
        prunedHash: null,
      },
    );
  }

  public recordRefusal(refusal: RefusalToRecord): Promise<Applied> {
    this.refused.push(refusal);
    this.last = refusal.mutationId;
    return Promise.resolve({ status: "refused", code: refusal.code });
  }

  public lastMutationId(): Promise<number> {
    return Promise.resolve(this.last);
  }

  public reached(): Promise<number> {
    return Promise.resolve(41);
  }
}

let sync: FakeSync;
let kept: Set<string>;
let erased: string[];
let refusesToErase: boolean;
let warnings: string[];

type Pushed = readonly [name: string, args: Record<string, unknown>];

function push(...mutations: readonly Pushed[]) {
  const handler = new PushMutationsCommandHandler(
    sync as unknown as SyncRepositoryPort,
    { organizationId: () => "org-1" } as AccountsService,
    new ClockService({
      now: () => NOW,
      elapsed: () => 0,
      timeZone: () => "UTC",
      timer: () => ({ cancel: () => undefined }),
    }),
    {
      settings: () => Promise.resolve(DEFAULT_DOCUMENT_SETTINGS),
      hasBlob: (held: unknown) =>
        Promise.resolve(
          JSON.stringify(held) ===
            JSON.stringify({ organizationId: "org-1", hash: HASH }),
        ),
    } as unknown as DocumentsService,
    {
      keeps: (kind: string) => Promise.resolve(kept.has(kind)),
    } as unknown as StorageService,
    {
      eraseUnused: (hash: string) => {
        erased.push(hash);
        return refusesToErase
          ? Promise.reject(new Error("the disk is gone"))
          : Promise.resolve();
      },
    } as unknown as DocumentBlobsService,
    {
      warn: (message) => {
        warnings.push(message);
      },
    },
  );
  return handler.execute(
    new PushMutationsCommand({
      memberId: "lea",
      managesLabels: true,
      clientId: "client-1",
      mutations: mutations.map(([name, args], index) => ({
        id: index + 1,
        name,
        args,
      })),
    }),
  );
}

beforeEach(() => {
  sync = new FakeSync();
  kept = new Set(["documents", "comments"]);
  erased = [];
  refusesToErase = false;
  warnings = [];
});

describe("PushMutationsCommandHandler", () => {
  it("applies each mutation as the member who pushes, for this organization", async () => {
    await push(["document.save", ARGS["document.save"]]);

    expect(sync.applied).toHaveLength(1);
    expect(sync.applied[0]).toMatchObject({
      memberId: "lea",
      clientId: "client-1",
      mutationId: 1,
      managesLabels: true,
      organizationId: "org-1",
      at: NOW,
    });
    await expect(sync.applied[0]?.hasBlob(HASH)).resolves.toBe(true);
    await expect(sync.applied[0]?.hasBlob("other")).resolves.toBe(false);
  });

  it("records a mutation it does not know or cannot read as refused, and moves on to the next", async () => {
    const pushed = await push(
      ["task.explode", {}],
      ["task.save", { ...ARGS["task.save"], title: 3 }],
      ["task.save", ARGS["task.save"]],
    );

    expect(pushed).toEqual({
      results: [
        { id: 1, status: "refused", code: "SYNC.UNKNOWN_MUTATION" },
        { id: 2, status: "refused", code: "SYNC.INVALID_ARGUMENTS" },
        { id: 3, status: "applied", code: null },
      ],
      lastMutationId: 3,
      reached: 41,
    });
    expect(sync.refused).toEqual(
      [
        { mutationId: 1, code: "SYNC.UNKNOWN_MUTATION" },
        { mutationId: 2, code: "SYNC.INVALID_ARGUMENTS" },
      ].map((refusal) => ({
        ...refusal,
        memberId: "lea",
        clientId: "client-1",
        at: NOW,
      })),
    );
  });

  it("gives a refusal of the database, and a mutation already applied, as they are", async () => {
    sync.answers = [
      { status: "refused", code: "SYNC.NOT_OWNER" },
      { status: "already-applied" },
    ];

    const { results } = await push(
      ["task.save", ARGS["task.save"]],
      ["task.save", ARGS["task.save"]],
    );

    expect(results).toEqual([
      { id: 1, status: "refused", code: "SYNC.NOT_OWNER" },
      { id: 2, status: "already-applied", code: null },
    ]);
    expect(erased).toEqual([]);
  });

  it("refuses the whole push on a gap, and applies nothing after it", async () => {
    sync.last = -1;

    await expect(
      push(["task.save", ARGS["task.save"]], ["task.save", ARGS["task.save"]]),
    ).rejects.toMatchObject({ code: "SYNC.MUTATION_OUT_OF_ORDER" });

    expect(sync.applied).toEqual([]);
  });

  it.each([
    [[], { task: true, document: false, thread: false, comment: false }],
    [
      ["documents"],
      { task: true, document: true, thread: false, comment: false },
    ],
    [
      ["comments"],
      { task: true, document: false, thread: true, comment: true },
    ],
  ])(
    "accepts everything when the organization keeps only %j, and says of each whether it is kept",
    async (kinds, expected) => {
      kept = new Set(kinds);

      const { results } = await push(
        ["task.save", ARGS["task.save"]],
        ["document.save", ARGS["document.save"]],
        ["commentThread.save", ARGS["commentThread.save"]],
        ["comment.save", ARGS["comment.save"]],
      );

      expect(results.map(({ status }) => status)).toEqual(
        Array.from({ length: 4 }, () => "applied"),
      );
      const [task, document, thread, comment] = sync.applied.map(
        ({ keep }) => keep,
      );
      expect({ task, document, thread, comment }).toEqual(expected);
    },
  );

  it("erases the content of a document it did not keep, and still answers when it cannot", async () => {
    sync.answers = [
      { status: "applied", reached: 1, prunedHash: HASH },
      { status: "applied", reached: 2, prunedHash: null },
    ];
    refusesToErase = true;

    const { results } = await push(
      ["document.save", ARGS["document.save"]],
      ["task.save", ARGS["task.save"]],
    );

    expect(erased).toEqual([HASH]);
    expect(warnings).toHaveLength(1);
    expect(results.map(({ status }) => status)).toEqual(["applied", "applied"]);
  });
});
